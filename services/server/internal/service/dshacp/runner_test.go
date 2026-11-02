package dshacp

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// probeEvents are real lines captured from `dsh --profile headless --json`.
const probeEvents = `{"type":"session","sessionId":"session-54f49986","cwd":"E:\\AI\\framegendev"}
{"type":"status","phase":"turn_start","turn":1}
{"type":"tool_call","callId":"call_00_ET","tool":"read","input":{"file_path":"docs/parity/GAP.md","limit":10}}
{"type":"tool_result","callId":"call_00_ET","status":"completed","result":"<content>ok</content>"}
{"type":"status","phase":"step_end","turn":1,"step":1,"usage":{"inputTokens":15796,"outputTokens":60,"totalTokens":15856}}
{"type":"text","text":"收到。"}
{"type":"final","text":"收到。"}
`

func TestConsumeParsesProbeEvents(t *testing.T) {
	runner := &CLIRunner{}
	var handled []Event
	outcome := runner.consume(strings.NewReader(probeEvents), func(event Event) error {
		handled = append(handled, event)
		return nil
	})

	if outcome.Events != 7 {
		t.Fatalf("events = %d, want 7", outcome.Events)
	}
	if outcome.SessionID != "session-54f49986" {
		t.Fatalf("session id = %q, want session-54f49986", outcome.SessionID)
	}
	if outcome.Usage.InputTokens != 15796 || outcome.Usage.OutputTokens != 60 || outcome.Usage.TotalTokens != 15856 {
		t.Fatalf("usage = %#v, want the step_end numbers", outcome.Usage)
	}
	if len(handled) != 7 {
		t.Fatalf("handled = %d, want 7", len(handled))
	}
}

func TestConsumeSkipsMalformedLines(t *testing.T) {
	runner := &CLIRunner{}
	stream := "not json\n{\"type\":\"text\",\"text\":\"ok\"}\n\n"
	outcome := runner.consume(strings.NewReader(stream), nil)
	if outcome.Events != 1 {
		t.Fatalf("events = %d, want 1", outcome.Events)
	}
}

func TestConsumeStopsWhenHandlerFails(t *testing.T) {
	runner := &CLIRunner{}
	outcome := runner.consume(strings.NewReader(probeEvents), func(Event) error {
		return errors.New("handler stop")
	})
	if outcome.Events != 1 {
		t.Fatalf("events = %d, want 1 before the handler stopped", outcome.Events)
	}
}

func TestRunRequiresCommand(t *testing.T) {
	for _, key := range []string{"PATH", "LOCALAPPDATA", "ProgramFiles", "ProgramFiles(x86)"} {
		t.Setenv(key, t.TempDir())
	}
	runner := &CLIRunner{}
	if _, err := runner.Run(context.Background(), RunRequest{Cwd: t.TempDir(), Task: "hi"}, nil); err == nil {
		t.Fatal("Run without a command should fail")
	}
}

func TestRunRequiresCwd(t *testing.T) {
	runner := &CLIRunner{Command: "dsh.cmd"}
	if _, err := runner.Run(context.Background(), RunRequest{Task: "hi"}, nil); err == nil {
		t.Fatal("Run without a cwd should fail")
	}
}

func TestRunAgainstBatchShim(t *testing.T) {
	if os.PathSeparator != '\\' {
		t.Skip("fixture is a Windows batch shim")
	}
	dir := t.TempDir()
	script := filepath.Join(dir, "fake-dsh.cmd")
	var body strings.Builder
	body.WriteString("@echo off\r\n")
	for _, line := range []string{"session", "status", "text"} {
		for _, candidate := range strings.Split(strings.TrimSpace(probeEvents), "\n") {
			if strings.Contains(candidate, `"type":"`+line+`"`) && !strings.Contains(candidate, "step_") {
				body.WriteString("echo " + candidate + "\r\n")
				break
			}
		}
	}
	if err := os.WriteFile(script, []byte(body.String()), 0o600); err != nil {
		t.Fatalf("WriteFile: %v", err)
	}

	runner := &CLIRunner{Command: script}
	outcome, err := runner.Run(context.Background(), RunRequest{Cwd: dir, Task: "hi"}, nil)
	if err != nil {
		t.Fatalf("Run: %v", err)
	}
	if outcome.Events != 3 {
		t.Fatalf("events = %d, want 3", outcome.Events)
	}
	if outcome.SessionID != "session-54f49986" {
		t.Fatalf("session id = %q, want session-54f49986", outcome.SessionID)
	}
}

func TestRunWithRetryDropsPrunedSession(t *testing.T) {
	var seen []string
	run := func(_ context.Context, request RunRequest, _ EventHandler) (RunOutcome, error) {
		seen = append(seen, request.SessionID)
		if request.SessionID != "" {
			return RunOutcome{}, errors.New("dsh exited: unknown session " + request.SessionID)
		}
		return RunOutcome{Events: 1, SessionID: "fresh"}, nil
	}

	outcome, err := runWithRetry(context.Background(), run, t.Logf, RunRequest{Task: "hi", SessionID: "stale"}, nil)
	if err != nil {
		t.Fatalf("runWithRetry: %v", err)
	}
	if len(seen) != 2 || seen[0] != "stale" || seen[1] != "" {
		t.Fatalf("attempted sessions = %#v, want [stale, \"\"]", seen)
	}
	if outcome.SessionID != "fresh" {
		t.Fatalf("outcome session = %q, want fresh", outcome.SessionID)
	}
}

func TestRunWithRetryKeepsRealFailures(t *testing.T) {
	calls := 0
	run := func(context.Context, RunRequest, EventHandler) (RunOutcome, error) {
		calls++
		return RunOutcome{}, errors.New("dsh exited: boom")
	}
	if _, err := runWithRetry(context.Background(), run, t.Logf, RunRequest{Task: "hi", SessionID: "s"}, nil); err == nil {
		t.Fatal("runWithRetry should surface unrelated failures")
	}
	if calls != 1 {
		t.Fatalf("calls = %d, want 1: unrelated errors must not be retried", calls)
	}
}

func TestIsMissingSessionError(t *testing.T) {
	tests := map[string]bool{
		"dsh exited: unknown session abc": true,
		"dsh exited: session not found":   true,
		"dsh exited: some other failure":  false,
	}
	for message, want := range tests {
		if got := isMissingSessionError(errors.New(message)); got != want {
			t.Errorf("isMissingSessionError(%q) = %v, want %v", message, got, want)
		}
	}
	if isMissingSessionError(nil) {
		t.Error("nil error must not be treated as a missing session")
	}
}

func TestTailBufferKeepsLastBytes(t *testing.T) {
	buffer := newTailBuffer(5)
	if _, err := buffer.Write([]byte("abcdefgh")); err != nil {
		t.Fatalf("Write: %v", err)
	}
	if buffer.String() != "defgh" {
		t.Fatalf("tail = %q, want defgh", buffer.String())
	}
}

func TestEnvironIsolatesInheritedDSHState(t *testing.T) {
	t.Setenv("DSH_PROFILE", "desktop")
	t.Setenv("DSH_SESSION_ID", "session-parent")
	runner := &CLIRunner{Home: `D:\dsh-home`}

	env := runner.environ()
	values := map[string]string{}
	for _, entry := range env {
		if key, value, ok := strings.Cut(entry, "="); ok {
			values[strings.ToUpper(key)] = value
		}
	}
	if got := values["DSH_PROFILE"]; got != "headless" {
		t.Fatalf("DSH_PROFILE = %q, want headless: the child must not inherit the parent profile", got)
	}
	if _, ok := values["DSH_SESSION_ID"]; ok {
		t.Fatal("DSH_SESSION_ID leaked into the child environment")
	}
	if got := values["DSH_HOME"]; got != `D:\dsh-home` {
		t.Fatalf("DSH_HOME = %q, want the configured home", got)
	}
}
