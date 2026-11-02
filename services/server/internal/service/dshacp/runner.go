package dshacp

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strings"
	"sync"

	acp "github.com/coder/acp-go-sdk"
)

// maxEventBytes bounds a single NDJSON event line read from the DSH child process.
const maxEventBytes = 64 << 20

// stderrTailBytes bounds how much child stderr is kept for error reporting.
const stderrTailBytes = 8 << 10

// RunRequest describes one headless DSH invocation.
type RunRequest struct {
	Cwd       string
	Task      string
	SessionID string
	// Model overrides the profile default through a --patch overlay; empty
	// means the profile's own default model is used.
	Model string
	// ModelProvider is the provider the profile pairs with Model. The DSH
	// plugin schema requires it alongside the model id.
	ModelProvider string
	// Reasoning is the reasoning level for this turn, e.g. "high". It is
	// written into the same agent-default-model overlay as the model, because
	// the level is a property of that plugin's config, not a CLI flag.
	Reasoning string
	// MCPServers are the client-provided MCP servers for this session. They are
	// re-mounted through a second --patch overlay of dsh-mcp-client entries.
	MCPServers []acp.McpServer
}

// EventHandler receives parsed DSH events in order.
type EventHandler func(Event) error

// RunOutcome summarises one completed headless run.
type RunOutcome struct {
	SessionID string
	Usage     acp.Usage
	Events    int
	Cancelled bool
}

// CommandRunner runs one headless DSH turn and streams its events.
type CommandRunner interface {
	Run(context.Context, RunRequest, EventHandler) (RunOutcome, error)
}

// CLIRunner runs the DSH headless CLI as a child process.
type CLIRunner struct {
	Command         string
	CommandProvider func() string
	Profile         string
	Home            string
	Stderr          io.Writer

	dumpOnce sync.Once
	dump     string
	dumpErr  error

	overlayOnce sync.Once
	overlay     ProviderOverlay
	overlayErr  error
}

// providerOverlay caches the provider list the DSH application owns for this
// process, the same way the profile dump is cached: one process serves one
// session, so an edit in the app applies to the next session or probe instead of
// half of one turn. Both the dump and the runs read it, which is what keeps the
// picker and the turn on the same list.
func (runner *CLIRunner) providerOverlay() (ProviderOverlay, error) {
	runner.overlayOnce.Do(func() {
		runner.overlay, runner.overlayErr = ReadProviderOverlay(runner.Home)
	})
	return runner.overlay, runner.overlayErr
}

// Run executes one headless turn, retrying once without a session id when the
// persisted DSH session has been pruned.
func (runner *CLIRunner) Run(ctx context.Context, request RunRequest, handle EventHandler) (RunOutcome, error) {
	return runWithRetry(ctx, runner.runOnce, runner.logf, request, handle)
}

// runWithRetry applies the session-retry policy around a single run.
func runWithRetry(
	ctx context.Context,
	run func(context.Context, RunRequest, EventHandler) (RunOutcome, error),
	logf func(string, ...any),
	request RunRequest,
	handle EventHandler,
) (RunOutcome, error) {
	outcome, err := run(ctx, request, handle)
	if err == nil || request.SessionID == "" || outcome.Events > 0 || !isMissingSessionError(err) {
		return outcome, err
	}
	logf("dsh session %s is unavailable, starting a new session: %v", request.SessionID, err)
	request.SessionID = ""
	return run(ctx, request, handle)
}

func (runner *CLIRunner) runOnce(ctx context.Context, request RunRequest, handle EventHandler) (RunOutcome, error) {
	command, commandErr := Launcher(runner.configuredCommand())
	if commandErr != nil {
		return RunOutcome{}, commandErr
	}
	cwd := strings.TrimSpace(request.Cwd)
	if cwd == "" {
		return RunOutcome{}, fmt.Errorf("dsh run requires a working directory")
	}

	profile := strings.TrimSpace(runner.Profile)
	if profile == "" {
		profile = "headless"
	}
	// Launcher flags (--patch) must precede the app args (--json, --session-id,
	// task): dsh parses everything after the app boundary as app arguments and
	// rejects an unknown --patch with a bare "exit status 1".
	args := []string{"--profile", profile}
	// The provider overlay comes first: it is the list the DSH app owns, and
	// the model overlay below overrides only the default route/model on top of
	// it. Both are launcher flags and must precede the app args.
	overlay, err := runner.providerOverlay()
	if err != nil {
		return RunOutcome{}, err
	}
	providerPatchPath, cleanupProviderPatch, err := writeProviderOverlayPatch(overlay)
	if err != nil {
		return RunOutcome{}, err
	}
	defer cleanupProviderPatch()
	if providerPatchPath != "" {
		args = append(args, "--patch", providerPatchPath)
	}
	patchPath, cleanupPatch, err := writeModelPatch(request.ModelProvider, request.Model, request.Reasoning)
	if err != nil {
		return RunOutcome{}, err
	}
	defer cleanupPatch()
	if patchPath != "" {
		args = append(args, "--patch", patchPath)
	}
	// The MCP overlay is a second patch layer: dsh applies --patch in order, and
	// the MCP entries are independent of the model override.
	mcpPatchPath, cleanupMCPPatch, err := writeMCPPatch(request.MCPServers)
	if err != nil {
		return RunOutcome{}, err
	}
	defer cleanupMCPPatch()
	if mcpPatchPath != "" {
		args = append(args, "--patch", mcpPatchPath)
	}
	args = append(args, "--json")
	if sessionID := strings.TrimSpace(request.SessionID); sessionID != "" {
		args = append(args, "--session-id", sessionID)
	}
	// The task travels on stdin: prompt text routinely contains quotes and
	// newlines, which no argv quoting rule survives intact.
	args = append(args, "-")

	cmd := newDSHCommand(ctx, command, args)
	cmd.Dir = cwd
	cmd.Env = append(runner.environ(), runner.credentialEnv(ctx)...)
	cmd.Stdin = strings.NewReader(request.Task)

	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return RunOutcome{}, fmt.Errorf("dsh stdout pipe: %w", err)
	}
	stderrTail := newTailBuffer(stderrTailBytes)
	if runner.Stderr != nil {
		cmd.Stderr = io.MultiWriter(runner.Stderr, stderrTail)
	} else {
		cmd.Stderr = stderrTail
	}

	if err := cmd.Start(); err != nil {
		return RunOutcome{}, fmt.Errorf("starting dsh: %w", err)
	}

	outcome := runner.consume(stdout, handle)

	waitErr := cmd.Wait()
	if ctxErr := ctx.Err(); ctxErr != nil {
		outcome.Cancelled = true
		return outcome, nil
	}
	if waitErr != nil {
		detail := strings.TrimSpace(stderrTail.String())
		if detail == "" {
			return outcome, fmt.Errorf("dsh exited: %w", waitErr)
		}
		return outcome, fmt.Errorf("dsh exited: %w: %s", waitErr, detail)
	}
	if outcome.Events == 0 {
		return outcome, fmt.Errorf("dsh produced no events for this turn")
	}
	return outcome, nil
}

func (runner *CLIRunner) consume(stream io.Reader, handle EventHandler) RunOutcome {
	outcome := RunOutcome{}
	scanner := bufio.NewScanner(stream)
	scanner.Buffer(make([]byte, 0, 256<<10), maxEventBytes)
	for scanner.Scan() {
		line := bytes.TrimSpace(scanner.Bytes())
		if len(line) == 0 {
			continue
		}
		var event Event
		if err := json.Unmarshal(line, &event); err != nil {
			runner.logf("skipping unparsable dsh event: %v", err)
			continue
		}
		outcome.Events++
		if event.Type == EventTypeSession && strings.TrimSpace(event.SessionID) != "" {
			outcome.SessionID = event.SessionID
		}
		if event.Usage != nil {
			outcome.Usage.InputTokens += event.Usage.InputTokens
			outcome.Usage.OutputTokens += event.Usage.OutputTokens
			outcome.Usage.TotalTokens += event.Usage.TotalTokens
		}
		if handle == nil {
			continue
		}
		if err := handle(event); err != nil {
			runner.logf("dsh event handler stopped: %v", err)
			return outcome
		}
	}
	if err := scanner.Err(); err != nil {
		runner.logf("reading dsh events: %v", err)
	}
	return outcome
}

func (runner *CLIRunner) environ() []string {
	profile := strings.TrimSpace(runner.Profile)
	if profile == "" {
		profile = "headless"
	}
	// Strip inherited DSH_* values: when the server itself runs inside a DSH
	// session, inheriting DSH_PROFILE/DSH_SESSION_ID would drag the child into
	// the parent's profile and session.
	env := make([]string, 0, len(os.Environ())+2)
	for _, entry := range os.Environ() {
		if strings.HasPrefix(strings.ToUpper(entry), "DSH_") {
			continue
		}
		env = append(env, entry)
	}
	env = append(env, "DSH_PROFILE="+profile)
	if home := strings.TrimSpace(runner.Home); home != "" {
		env = append(env, "DSH_HOME="+home)
	}
	return env
}

func (runner *CLIRunner) logf(format string, args ...any) {
	if runner.Stderr == nil {
		return
	}
	fmt.Fprintf(runner.Stderr, "dsh-acp: "+format+"\n", args...)
}

func isMissingSessionError(err error) bool {
	if err == nil {
		return false
	}
	message := strings.ToLower(err.Error())
	for _, marker := range []string{"unknown session", "session not found", "no such session"} {
		if strings.Contains(message, marker) {
			return true
		}
	}
	return false
}

// tailBuffer keeps the last N bytes written to it.
type tailBuffer struct {
	limit int
	data  []byte
}

func newTailBuffer(limit int) *tailBuffer {
	return &tailBuffer{limit: limit}
}

func (buffer *tailBuffer) Write(chunk []byte) (int, error) {
	buffer.data = append(buffer.data, chunk...)
	if len(buffer.data) > buffer.limit {
		buffer.data = buffer.data[len(buffer.data)-buffer.limit:]
	}
	return len(chunk), nil
}

func (buffer *tailBuffer) String() string {
	return string(buffer.data)
}

func (runner *CLIRunner) configuredCommand() string {
	if runner.CommandProvider != nil {
		return runner.CommandProvider()
	}
	return runner.Command
}
