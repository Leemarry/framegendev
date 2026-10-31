package codex

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/codexapp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/agent"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/settings"
)

type fakeConnection struct {
	configRaw  json.RawMessage
	calls      []string
	params     map[string]map[string]any
	messages   []codexapp.Message
	failures   map[string]error
	responses  int
	afterStart func()
	closed     bool
}

func (f *fakeConnection) Call(_ context.Context, method string, input, output any) error {
	f.calls = append(f.calls, method)
	if f.params == nil {
		f.params = map[string]map[string]any{}
	}
	raw, _ := json.Marshal(input)
	var p map[string]any
	_ = json.Unmarshal(raw, &p)
	f.params[method] = p
	if err := f.failures[method]; err != nil {
		return err
	}
	var result any = map[string]any{}
	switch method {
	case "thread/start", "thread/resume":
		result = map[string]any{"thread": map[string]string{"id": "thread-native"}}
	case "turn/start":
		result = map[string]any{"turn": map[string]string{"id": "turn-1"}}
		if f.afterStart != nil {
			f.afterStart()
		}
	case "config/read":
		if len(f.configRaw) > 0 {
			return json.Unmarshal(f.configRaw, output)
		}
		result = map[string]any{"config": map[string]string{"model": "custom-model", "model_reasoning_effort": "high"}}
	}
	if output != nil {
		raw, _ = json.Marshal(result)
		return json.Unmarshal(raw, output)
	}
	return nil
}
func (f *fakeConnection) Next(ctx context.Context) (codexapp.Message, error) {
	if ctx.Err() != nil {
		return codexapp.Message{}, ctx.Err()
	}
	if len(f.messages) == 0 {
		return codexapp.Message{}, io.EOF
	}
	m := f.messages[0]
	f.messages = f.messages[1:]
	return m, nil
}
func (f *fakeConnection) Respond(_ json.RawMessage, _ any) error   { f.responses++; return nil }
func (f *fakeConnection) Reject(_ json.RawMessage, _ string) error { return nil }
func (f *fakeConnection) Close()                                   { f.closed = true }
func message(method string, params any) codexapp.Message {
	raw, _ := json.Marshal(params)
	return codexapp.Message{Method: method, Params: raw}
}
func completedMessages() []codexapp.Message {
	return []codexapp.Message{
		message("item/completed", map[string]any{"threadId": "thread-native", "turnId": "turn-1", "item": map[string]string{"id": "answer", "type": "agentMessage", "phase": "final_answer", "text": "test complete"}}),
		message("turn/completed", map[string]any{"threadId": "thread-native", "turn": map[string]string{"id": "turn-1", "status": "completed"}}),
	}
}
func runnerFixture(f *fakeConnection) *Runner {
	r := NewRunner(func(context.Context) (settings.CodexRuntime, error) {
		return settings.CodexRuntime{Fingerprint: "local-config"}, nil
	}, func(agent.AgentRunRequest) string { return "project instructions" }, func(context.Context, agent.AgentRunRequest) string { return "saved conversation" })
	r.start = func(context.Context, codexapp.Launch) (Connection, error) { return f, nil }
	return r
}
func count(calls []string, method string) int {
	n := 0
	for _, m := range calls {
		if m == method {
			n++
		}
	}
	return n
}

func TestNativeRunPersistsBeforeTurnAndResumes(t *testing.T) {
	f := &fakeConnection{messages: completedMessages()}
	r := runnerFixture(f)
	req := agent.AgentRunRequest{SessionID: "session", RunID: "run", Prompt: "hello", WorkingDir: t.TempDir()}
	bound := false
	req.BindCodexThread = func(id, fp string) error {
		bound = id != "" && fp != ""
		if count(f.calls, "turn/start") != 0 {
			t.Fatal("turn submitted before binding")
		}
		return nil
	}
	f.afterStart = func() {
		if !bound {
			t.Fatal("binding missing")
		}
	}
	first, err := r.Run(context.Background(), req, func(agent.AgentEvent) {})
	if err != nil || first.Message != "test complete" {
		t.Fatalf("run: %+v %v", first, err)
	}
	if first.ACPSessionID != "" {
		t.Fatal("native id reused legacy column")
	}
	if _, ok := f.params["thread/start"]["model"]; ok {
		t.Fatal("local model overridden")
	}
	if f.params["thread/start"]["developerInstructions"] != "project instructions" {
		t.Fatal("missing native instructions")
	}
	next := &fakeConnection{messages: completedMessages()}
	r.start = func(context.Context, codexapp.Launch) (Connection, error) { return next, nil }
	req.CodexThreadID = first.CodexThreadID
	req.CodexFingerprint = first.CodexFingerprint
	req.BindCodexThread = nil
	if _, err = r.Run(context.Background(), req, func(agent.AgentEvent) {}); err != nil {
		t.Fatal(err)
	}
	if count(next.calls, "thread/resume") != 1 || count(next.calls, "thread/start") != 0 {
		t.Fatalf("wrong resume calls %v", next.calls)
	}
}

func TestNativeFailuresNeverResubmitOrClearBinding(t *testing.T) {
	for _, method := range []string{"thread/start", "turn/start"} {
		t.Run(method, func(t *testing.T) {
			f := &fakeConnection{failures: map[string]error{method: errors.New("authentication failed")}}
			r := runnerFixture(f)
			bound := 0
			result, err := r.Run(context.Background(), agent.AgentRunRequest{RunID: "run", BindCodexThread: func(string, string) error { bound++; return nil }}, func(agent.AgentEvent) {})
			if err == nil {
				t.Fatal("expected error")
			}
			if count(f.calls, "turn/start") > 1 {
				t.Fatal("turn retried")
			}
			if method == "thread/start" && bound != 0 {
				t.Fatal("failed thread persisted")
			}
			if method == "turn/start" && (bound != 1 || result.CodexThreadID == "") {
				t.Fatal("valid binding lost on model error")
			}
		})
	}
	f := &fakeConnection{}
	r := runnerFixture(f)
	_, err := r.Run(context.Background(), agent.AgentRunRequest{RunID: "r", BindCodexThread: func(string, string) error { return errors.New("disk full") }}, func(agent.AgentEvent) {})
	if err == nil || count(f.calls, "turn/start") != 0 {
		t.Fatal("submitted despite failed durable binding")
	}
}

func TestNativeCancelInterruptsWithoutRetry(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	f := &fakeConnection{afterStart: cancel}
	r := runnerFixture(f)
	_, err := r.Run(ctx, agent.AgentRunRequest{RunID: "r"}, func(agent.AgentEvent) {})
	if !errors.Is(err, context.Canceled) || count(f.calls, "turn/interrupt") != 1 || count(f.calls, "turn/start") != 1 {
		t.Fatalf("cancel %v %v", err, f.calls)
	}
}

func TestNativeApprovalIsSessionScopedAndConsumedOnce(t *testing.T) {
	approval := message("item/commandExecution/requestApproval", map[string]string{"threadId": "thread-native", "turnId": "turn-1", "itemId": "tool-1", "command": "read test fixture"})
	approval.ID = json.RawMessage("42")
	f := &fakeConnection{messages: append([]codexapp.Message{approval}, completedMessages()...)}
	r := runnerFixture(f)
	_, err := r.Run(context.Background(), agent.AgentRunRequest{SessionID: "s", RunID: "r"}, func(e agent.AgentEvent) {
		if e.ACP == nil || e.ACP.Kind != "permissionRequest" {
			return
		}
		id := e.ACP.PermissionRequest.RequestID
		if err := r.ResolvePermission("other", id, "accept", false); err == nil {
			t.Fatal("cross-session approval")
		}
		if err := r.ResolvePermission("s", id, "accept", false); err != nil {
			t.Fatal(err)
		}
		if err := r.ResolvePermission("s", id, "accept", false); err == nil {
			t.Fatal("duplicate approval accepted")
		}
	})
	if err != nil || f.responses != 1 || len(r.PendingPermissions("s")) != 0 {
		t.Fatalf("approval: %v responses=%d", err, f.responses)
	}
}

func TestNativeModelDiscoveryRetainsConfiguredCustomModel(t *testing.T) {
	f := &fakeConnection{failures: map[string]error{"model/list": errors.New("unsupported model listing")}}
	r := runnerFixture(f)
	cfg, err := r.InspectSessionConfig(context.Background(), "", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Model.CurrentValue != "local-default" || len(cfg.Model.Options) != 2 || cfg.Model.Options[1].Value != "custom-model" {
		t.Fatalf("config %+v", cfg.Model)
	}
	if count(f.calls, "thread/start") != 0 || count(f.calls, "turn/start") != 0 {
		t.Fatal("inspection created work")
	}
}

func TestNativeChangedConfigurationReplaysHistory(t *testing.T) {
	f := &fakeConnection{messages: completedMessages()}
	r := runnerFixture(f)
	notice := false
	_, err := r.Run(context.Background(), agent.AgentRunRequest{RunID: "r", CodexThreadID: "old", CodexFingerprint: "changed", Prompt: "next"}, func(e agent.AgentEvent) {
		if strings.Contains(e.Message, "续接") {
			notice = true
		}
	})
	if err != nil || !notice || count(f.calls, "thread/resume") != 0 {
		t.Fatalf("rebuild %v %v", err, f.calls)
	}
	raw := fmt.Sprint(f.params["turn/start"]["input"])
	if !strings.Contains(raw, "saved conversation") {
		t.Fatal("history missing")
	}
}

func TestNativeResumeAuthenticationFailureDoesNotReplaceThread(t *testing.T) {
	f := &fakeConnection{messages: completedMessages()}
	r := runnerFixture(f)
	req := agent.AgentRunRequest{RunID: "r"}
	result, err := r.Run(context.Background(), req, func(agent.AgentEvent) {})
	if err != nil {
		t.Fatal(err)
	}
	next := &fakeConnection{failures: map[string]error{"thread/resume": &codexapp.RPCError{Code: -32000, Message: "authentication failed"}}}
	r.start = func(context.Context, codexapp.Launch) (Connection, error) { return next, nil }
	req.CodexThreadID = result.CodexThreadID
	req.CodexFingerprint = result.CodexFingerprint
	_, err = r.Run(context.Background(), req, func(agent.AgentEvent) {})
	if err == nil || count(next.calls, "thread/start") != 0 || count(next.calls, "turn/start") != 0 {
		t.Fatal("authentication failure replaced thread")
	}
}

func TestNativeEquivalentConfigMapOrderResumesExistingThread(t *testing.T) {
	firstConnection := &fakeConnection{messages: completedMessages(), configRaw: json.RawMessage("{\"config\":{\"model\":\"custom-model\",\"mcp_servers\":{\"b\":{\"url\":\"https://b.invalid\"},\"a\":{\"url\":\"https://a.invalid\"}}}}")}
	r := runnerFixture(firstConnection)
	req := agent.AgentRunRequest{RunID: "same-config"}
	first, err := r.Run(context.Background(), req, func(agent.AgentEvent) {})
	if err != nil {
		t.Fatal(err)
	}
	next := &fakeConnection{messages: completedMessages(), configRaw: json.RawMessage("{\"config\":{\"mcp_servers\":{\"a\":{\"url\":\"https://a.invalid\"},\"b\":{\"url\":\"https://b.invalid\"}},\"model\":\"custom-model\"}}")}
	r.start = func(context.Context, codexapp.Launch) (Connection, error) { return next, nil }
	req.CodexThreadID = first.CodexThreadID
	req.CodexFingerprint = first.CodexFingerprint
	if _, err = r.Run(context.Background(), req, func(agent.AgentEvent) {}); err != nil {
		t.Fatal(err)
	}
	if count(next.calls, "thread/resume") != 1 || count(next.calls, "thread/start") != 0 {
		t.Fatal("equivalent config rebuilt native thread")
	}
}
