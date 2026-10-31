package dshacp_test

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	acp "github.com/coder/acp-go-sdk"
	mcpsdk "github.com/modelcontextprotocol/go-sdk/mcp"
)

// smokeMCPServerEnv turns this test binary into a one-tool MCP stdio server.
const smokeMCPServerEnv = "DSHACP_TEST_MCP_STDIO"

// TestMain lets the test binary double as an MCP stdio server. Serving MCP over
// the test binary's own stdio keeps the bridge test free of a second build step.
func TestMain(m *testing.M) {
	if os.Getenv(smokeMCPServerEnv) == "1" {
		runSmokeMCPServer()
		return
	}
	os.Exit(m.Run())
}

// runSmokeMCPServer exposes a single `ping` tool and blocks until stdin closes.
func runSmokeMCPServer() {
	server := mcpsdk.NewServer(&mcpsdk.Implementation{Name: "smoke", Version: "0.0.1"}, nil)
	mcpsdk.AddTool(server, &mcpsdk.Tool{
		Name:        "ping",
		Description: "Returns pong.",
	}, func(context.Context, *mcpsdk.CallToolRequest, struct{}) (*mcpsdk.CallToolResult, any, error) {
		return &mcpsdk.CallToolResult{
			Content: []mcpsdk.Content{&mcpsdk.TextContent{Text: "pong"}},
		}, nil, nil
	})
	if err := server.Run(context.Background(), &mcpsdk.IOTransport{Reader: os.Stdin, Writer: os.Stdout}); err != nil {
		os.Exit(1)
	}
	os.Exit(0)
}

// TestEndToEndWithRealDSH speaks ACP to a freshly built dsh-acp binary and lets
// the adapter drive the real DeepSeek Harness CLI. It is skipped unless DSH_CLI
// points at an installed dsh launcher, because it needs credentials and network.
func TestEndToEndWithRealDSH(t *testing.T) {
	dshCLI := strings.TrimSpace(os.Getenv("DSH_CLI"))
	if dshCLI == "" {
		t.Skip("set DSH_CLI to an installed dsh launcher to run the end-to-end check")
	}

	adapter := filepath.Join(t.TempDir(), "dsh-acp"+exeSuffix())
	build := exec.Command("go", "build", "-o", adapter, "./cmd/dsh-acp")
	build.Dir = filepath.Join("..", "..", "..")
	if output, err := build.CombinedOutput(); err != nil {
		t.Fatalf("building dsh-acp: %v\n%s", err, output)
	}

	workspace := t.TempDir()
	child := exec.Command(adapter)
	child.Dir = workspace
	child.Env = append(os.Environ(), "MEDIAGO_DSH_CLI="+dshCLI)
	stdin, err := child.StdinPipe()
	if err != nil {
		t.Fatalf("stdin pipe: %v", err)
	}
	stdout, err := child.StdoutPipe()
	if err != nil {
		t.Fatalf("stdout pipe: %v", err)
	}
	child.Stderr = os.Stderr
	if err := child.Start(); err != nil {
		t.Fatalf("starting dsh-acp: %v", err)
	}
	t.Cleanup(func() {
		_ = child.Process.Kill()
		_, _ = child.Process.Wait()
	})

	client := &recordingClient{}
	conn := acp.NewClientSideConnection(client, stdin, stdout)
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()

	if _, err := conn.Initialize(ctx, acp.InitializeRequest{ProtocolVersion: acp.ProtocolVersionNumber}); err != nil {
		t.Fatalf("initialize: %v", err)
	}
	session, err := conn.NewSession(ctx, acp.NewSessionRequest{
		Cwd:        workspace,
		McpServers: []acp.McpServer{},
	})
	if err != nil {
		t.Fatalf("new session: %v", err)
	}
	response, err := conn.Prompt(ctx, acp.PromptRequest{
		SessionId: session.SessionId,
		Prompt:    []acp.ContentBlock{acp.TextBlock("只回答两个字：收到。不要读取文件，不要执行命令。")},
	})
	if err != nil {
		t.Fatalf("prompt: %v", err)
	}
	if response.StopReason != acp.StopReasonEndTurn {
		t.Fatalf("stop reason = %q, want end_turn", response.StopReason)
	}
	if text := client.message(); !strings.Contains(text, "收到") {
		t.Fatalf("streamed message = %q, want it to contain 收到", text)
	}
}

// TestEndToEndMCPBridgeWithRealDSH pins the MCP bridge end to end: the agent is
// handed an MCP server over ACP `session/new`, dsh-acp must translate it into a
// `dsh-mcp-client` profile entry and mount it, and the model must then see the
// namespaced tool. Without this guard the adapter can silently regress to a DSH
// with no MediaGo tools at all — the exact failure this bridge exists to fix.
func TestEndToEndMCPBridgeWithRealDSH(t *testing.T) {
	dshCLI := strings.TrimSpace(os.Getenv("DSH_CLI"))
	if dshCLI == "" {
		t.Skip("set DSH_CLI to an installed dsh launcher to run the end-to-end check")
	}

	adapter := filepath.Join(t.TempDir(), "dsh-acp"+exeSuffix())
	build := exec.Command("go", "build", "-o", adapter, "./cmd/dsh-acp")
	build.Dir = filepath.Join("..", "..", "..")
	if output, err := build.CombinedOutput(); err != nil {
		t.Fatalf("building dsh-acp: %v\n%s", err, output)
	}

	self, err := os.Executable()
	if err != nil {
		t.Fatalf("locating test binary: %v", err)
	}

	workspace := t.TempDir()
	child := exec.Command(adapter)
	child.Dir = workspace
	child.Env = append(os.Environ(), "MEDIAGO_DSH_CLI="+dshCLI)
	stdin, err := child.StdinPipe()
	if err != nil {
		t.Fatalf("stdin pipe: %v", err)
	}
	stdout, err := child.StdoutPipe()
	if err != nil {
		t.Fatalf("stdout pipe: %v", err)
	}
	child.Stderr = os.Stderr
	if err := child.Start(); err != nil {
		t.Fatalf("starting dsh-acp: %v", err)
	}
	t.Cleanup(func() {
		_ = child.Process.Kill()
		_, _ = child.Process.Wait()
	})

	client := &recordingClient{}
	conn := acp.NewClientSideConnection(client, stdin, stdout)
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()

	if _, err := conn.Initialize(ctx, acp.InitializeRequest{ProtocolVersion: acp.ProtocolVersionNumber}); err != nil {
		t.Fatalf("initialize: %v", err)
	}
	session, err := conn.NewSession(ctx, acp.NewSessionRequest{
		Cwd: workspace,
		McpServers: []acp.McpServer{{
			Stdio: &acp.McpServerStdio{
				Name:    "smoke",
				Command: self,
				Args:    []string{"-test.run=TestMain"},
				Env:     []acp.EnvVariable{{Name: smokeMCPServerEnv, Value: "1"}},
			},
		}},
	})
	if err != nil {
		t.Fatalf("new session: %v", err)
	}
	response, err := conn.Prompt(ctx, acp.PromptRequest{
		SessionId: session.SessionId,
		Prompt: []acp.ContentBlock{acp.TextBlock(
			"不要调用任何工具。只回答一行：列出你可用的、名称以 mcp__ 开头的工具名，逗号分隔；没有就写 none。",
		)},
	})
	if err != nil {
		t.Fatalf("prompt: %v", err)
	}
	if response.StopReason != acp.StopReasonEndTurn {
		t.Fatalf("stop reason = %q, want end_turn", response.StopReason)
	}
	if text := client.message(); !strings.Contains(text, "mcp__smoke__ping") {
		t.Fatalf("streamed message = %q, want it to list mcp__smoke__ping; the MCP bridge did not reach the model", text)
	}
}

// TestEndToEndRoutesAroundDeadProviderWithRealDSH pins the failure this fallback
// exists for: the profile's default provider has no credential, a sibling route
// does, and a turn must still complete. Without the fallback DSH refuses the
// whole turn with MISSING_CREDENTIAL.
//
// It needs a profile whose default provider is dead and whose second provider
// has a key, so it points at DSH_PROFILE_FALLBACK and copies that profile under
// a scratch name to keep the user's own profiles untouched.
func TestEndToEndRoutesAroundDeadProviderWithRealDSH(t *testing.T) {
	dshCLI := strings.TrimSpace(os.Getenv("DSH_CLI"))
	source := strings.TrimSpace(os.Getenv("DSH_PROFILE_FALLBACK"))
	if dshCLI == "" || source == "" {
		t.Skip("set DSH_CLI and DSH_PROFILE_FALLBACK to run the provider-fallback check")
	}

	dshHome := strings.TrimSpace(os.Getenv("DSH_HOME"))
	if dshHome == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			t.Fatalf("user home: %v", err)
		}
		dshHome = filepath.Join(home, ".dsh")
	}
	profile := "verify-fallback-" + fmt.Sprint(time.Now().UnixNano())
	scratch := filepath.Join(dshHome, "profiles", profile)
	if err := os.CopyFS(scratch, os.DirFS(source)); err != nil {
		t.Fatalf("copying %s to %s: %v", source, scratch, err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(scratch) })

	adapter := filepath.Join(t.TempDir(), "dsh-acp"+exeSuffix())
	build := exec.Command("go", "build", "-o", adapter, "./cmd/dsh-acp")
	build.Dir = filepath.Join("..", "..", "..")
	if output, err := build.CombinedOutput(); err != nil {
		t.Fatalf("building dsh-acp: %v\n%s", err, output)
	}

	workspace := t.TempDir()
	child := exec.Command(adapter)
	child.Dir = workspace
	child.Env = append(os.Environ(),
		"MEDIAGO_DSH_CLI="+dshCLI,
		"MEDIAGO_DSH_PROFILE="+profile,
	)
	stdin, err := child.StdinPipe()
	if err != nil {
		t.Fatalf("stdin pipe: %v", err)
	}
	stdout, err := child.StdoutPipe()
	if err != nil {
		t.Fatalf("stdout pipe: %v", err)
	}
	child.Stderr = os.Stderr
	if err := child.Start(); err != nil {
		t.Fatalf("starting dsh-acp: %v", err)
	}
	t.Cleanup(func() {
		_ = child.Process.Kill()
		_, _ = child.Process.Wait()
	})

	client := &recordingClient{}
	conn := acp.NewClientSideConnection(client, stdin, stdout)
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()

	if _, err := conn.Initialize(ctx, acp.InitializeRequest{ProtocolVersion: acp.ProtocolVersionNumber}); err != nil {
		t.Fatalf("initialize: %v", err)
	}
	session, err := conn.NewSession(ctx, acp.NewSessionRequest{
		Cwd:        workspace,
		McpServers: []acp.McpServer{},
	})
	if err != nil {
		t.Fatalf("new session: %v", err)
	}
	response, err := conn.Prompt(ctx, acp.PromptRequest{
		SessionId: session.SessionId,
		Prompt:    []acp.ContentBlock{acp.TextBlock("只回答两个字：收到。不要读取文件，不要执行命令。")},
	})
	if err != nil {
		t.Fatalf("prompt failed, the adapter did not route around the dead provider: %v", err)
	}
	if response.StopReason != acp.StopReasonEndTurn {
		t.Fatalf("stop reason = %q, want end_turn", response.StopReason)
	}
	if text := client.message(); !strings.Contains(text, "收到") {
		t.Fatalf("streamed message = %q, want it to contain 收到", text)
	}
}

// recordingClient captures streamed agent messages for assertions.
type recordingClient struct {
	builder strings.Builder
}

func (client *recordingClient) message() string { return client.builder.String() }

func (client *recordingClient) SessionUpdate(_ context.Context, notification acp.SessionNotification) error {
	if chunk := notification.Update.AgentMessageChunk; chunk != nil && chunk.Content.Text != nil {
		client.builder.WriteString(chunk.Content.Text.Text)
	}
	return nil
}

func (client *recordingClient) RequestPermission(context.Context, acp.RequestPermissionRequest) (acp.RequestPermissionResponse, error) {
	return acp.RequestPermissionResponse{
		Outcome: acp.RequestPermissionOutcome{Cancelled: &acp.RequestPermissionOutcomeCancelled{}},
	}, nil
}

func (client *recordingClient) ReadTextFile(context.Context, acp.ReadTextFileRequest) (acp.ReadTextFileResponse, error) {
	return acp.ReadTextFileResponse{}, fmt.Errorf("dsh-acp must not request file reads")
}

func (client *recordingClient) WriteTextFile(context.Context, acp.WriteTextFileRequest) (acp.WriteTextFileResponse, error) {
	return acp.WriteTextFileResponse{}, fmt.Errorf("dsh-acp must not request file writes")
}

func (client *recordingClient) CreateTerminal(context.Context, acp.CreateTerminalRequest) (acp.CreateTerminalResponse, error) {
	return acp.CreateTerminalResponse{}, fmt.Errorf("dsh-acp must not create terminals")
}

func (client *recordingClient) KillTerminal(context.Context, acp.KillTerminalRequest) (acp.KillTerminalResponse, error) {
	return acp.KillTerminalResponse{}, fmt.Errorf("dsh-acp must not kill terminals")
}

func (client *recordingClient) ReleaseTerminal(context.Context, acp.ReleaseTerminalRequest) (acp.ReleaseTerminalResponse, error) {
	return acp.ReleaseTerminalResponse{}, fmt.Errorf("dsh-acp must not release terminals")
}

func (client *recordingClient) TerminalOutput(context.Context, acp.TerminalOutputRequest) (acp.TerminalOutputResponse, error) {
	return acp.TerminalOutputResponse{}, fmt.Errorf("dsh-acp must not read terminals")
}

func (client *recordingClient) WaitForTerminalExit(context.Context, acp.WaitForTerminalExitRequest) (acp.WaitForTerminalExitResponse, error) {
	return acp.WaitForTerminalExitResponse{}, fmt.Errorf("dsh-acp must not wait for terminals")
}

func exeSuffix() string {
	if os.PathSeparator == '\\' {
		return ".exe"
	}
	return ""
}
