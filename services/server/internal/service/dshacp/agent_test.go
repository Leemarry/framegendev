package dshacp

import (
	"context"
	"errors"
	"strings"
	"testing"

	acp "github.com/coder/acp-go-sdk"
)

type fakeRunner struct {
	outcome  RunOutcome
	err      error
	requests []RunRequest
	events   []Event
}

func (runner *fakeRunner) Run(_ context.Context, request RunRequest, handle EventHandler) (RunOutcome, error) {
	runner.requests = append(runner.requests, request)
	if runner.err != nil {
		return runner.outcome, runner.err
	}
	for _, event := range runner.events {
		if handle == nil {
			continue
		}
		if err := handle(event); err != nil {
			return runner.outcome, err
		}
	}
	return runner.outcome, nil
}

func newTestAgent(runner CommandRunner) (*Agent, *[]acp.SessionUpdate) {
	updates := &[]acp.SessionUpdate{}
	agent := NewAgent(runner)
	agent.publisher = func(_ context.Context, _ acp.SessionId, update acp.SessionUpdate) error {
		*updates = append(*updates, update)
		return nil
	}
	return agent, updates
}

func newTestSession(t *testing.T, agent *Agent) acp.SessionId {
	t.Helper()
	response, err := agent.NewSession(context.Background(), acp.NewSessionRequest{Cwd: t.TempDir()})
	if err != nil {
		t.Fatalf("NewSession: %v", err)
	}
	return response.SessionId
}

func TestPromptStreamsUpdatesAndRemembersDSHSession(t *testing.T) {
	runner := &fakeRunner{
		outcome: RunOutcome{SessionID: "dsh-session-1", Usage: acp.Usage{InputTokens: 10, OutputTokens: 2, TotalTokens: 12}, Events: 4},
		events: []Event{
			{Type: EventTypeSession, SessionID: "dsh-session-1"},
			{Type: EventTypeStatus, Phase: "turn_start"},
			{Type: EventTypeText, Text: "收到。"},
			{Type: EventTypeFinal, Text: "收到。"},
		},
	}
	agent, updates := newTestAgent(runner)
	sessionID := newTestSession(t, agent)

	response, err := agent.Prompt(context.Background(), acp.PromptRequest{
		SessionId: sessionID,
		Prompt:    []acp.ContentBlock{acp.TextBlock("你好")},
	})
	if err != nil {
		t.Fatalf("Prompt: %v", err)
	}
	if response.StopReason != acp.StopReasonEndTurn {
		t.Fatalf("stop reason = %q, want end_turn", response.StopReason)
	}
	if response.Usage == nil || response.Usage.TotalTokens != 12 {
		t.Fatalf("usage = %#v, want total 12", response.Usage)
	}
	if len(*updates) != 1 || (*updates)[0].AgentMessageChunk == nil {
		t.Fatalf("updates = %#v, want one agent message chunk", *updates)
	}
	if runner.requests[0].Task != "你好" {
		t.Fatalf("task = %q, want 你好", runner.requests[0].Task)
	}

	// A second turn must resume the DSH session created by the first one.
	if _, err := agent.Prompt(context.Background(), acp.PromptRequest{
		SessionId: sessionID,
		Prompt:    []acp.ContentBlock{acp.TextBlock("继续")},
	}); err != nil {
		t.Fatalf("second Prompt: %v", err)
	}
	if len(runner.requests) != 2 {
		t.Fatalf("requests = %d, want 2", len(runner.requests))
	}
	if runner.requests[1].SessionID != "dsh-session-1" {
		t.Fatalf("second request session id = %q, want dsh-session-1", runner.requests[1].SessionID)
	}
}

// TestSessionCarriesMCPServersIntoRuns pins the wiring that makes MediaGo's
// document and generation tools reachable from this backend at all: whatever the
// client sends on session/new must reach every run of that session.
func TestSessionCarriesMCPServersIntoRuns(t *testing.T) {
	runner := &fakeRunner{outcome: RunOutcome{Events: 1}}
	agent, _ := newTestAgent(runner)

	servers := []acp.McpServer{
		httpServer("mediago_drama", "http://127.0.0.1:8090/api/v1/mcp/document"),
		httpServer("mediago_drama_generation", "http://127.0.0.1:8090/api/v1/mcp/generation"),
	}
	response, err := agent.NewSession(context.Background(), acp.NewSessionRequest{
		Cwd:        t.TempDir(),
		McpServers: servers,
	})
	if err != nil {
		t.Fatalf("NewSession: %v", err)
	}

	for _, task := range []string{"第一轮", "第二轮"} {
		if _, err := agent.Prompt(context.Background(), acp.PromptRequest{
			SessionId: response.SessionId,
			Prompt:    []acp.ContentBlock{acp.TextBlock(task)},
		}); err != nil {
			t.Fatalf("Prompt %q: %v", task, err)
		}
	}

	if len(runner.requests) != 2 {
		t.Fatalf("requests = %d, want 2", len(runner.requests))
	}
	for index, request := range runner.requests {
		if len(request.MCPServers) != len(servers) {
			t.Fatalf("request %d carries %d MCP servers, want %d", index, len(request.MCPServers), len(servers))
		}
		if request.MCPServers[0].Http == nil || request.MCPServers[0].Http.Name != "mediago_drama" {
			t.Fatalf("request %d MCP server = %#v", index, request.MCPServers[0])
		}
	}
}

// TestInitializeAdvertisesHTTPMCP pins the capability handshake: without it the
// client never sends the HTTP MCP servers MediaGo Drama publishes.
func TestInitializeAdvertisesHTTPMCP(t *testing.T) {
	agent, _ := newTestAgent(&fakeRunner{})
	response, err := agent.Initialize(context.Background(), acp.InitializeRequest{})
	if err != nil {
		t.Fatalf("Initialize: %v", err)
	}
	if !response.AgentCapabilities.McpCapabilities.Http {
		t.Fatal("agent must advertise MCP HTTP support, otherwise the client never sends MediaGo Drama's servers")
	}
	if response.AgentCapabilities.LoadSession {
		t.Fatal("dshacp cannot load sessions; advertising it would mislead the client")
	}
}

func TestPromptRejectsEmptyPrompt(t *testing.T) {
	agent, _ := newTestAgent(&fakeRunner{})
	sessionID := newTestSession(t, agent)

	if _, err := agent.Prompt(context.Background(), acp.PromptRequest{SessionId: sessionID}); err == nil {
		t.Fatal("Prompt with no content blocks should fail")
	}
}

func TestPromptRejectsUnknownSession(t *testing.T) {
	agent, _ := newTestAgent(&fakeRunner{})
	_, err := agent.Prompt(context.Background(), acp.PromptRequest{
		SessionId: "missing",
		Prompt:    []acp.ContentBlock{acp.TextBlock("hi")},
	})
	if err == nil {
		t.Fatal("Prompt for an unknown session should fail")
	}
}

func TestPromptReportsCancelledTurn(t *testing.T) {
	runner := &fakeRunner{outcome: RunOutcome{Cancelled: true, Events: 1}}
	agent, _ := newTestAgent(runner)
	sessionID := newTestSession(t, agent)

	response, err := agent.Prompt(context.Background(), acp.PromptRequest{
		SessionId: sessionID,
		Prompt:    []acp.ContentBlock{acp.TextBlock("跑很久")},
	})
	if err != nil {
		t.Fatalf("Prompt: %v", err)
	}
	if response.StopReason != acp.StopReasonCancelled {
		t.Fatalf("stop reason = %q, want cancelled", response.StopReason)
	}
	if response.Usage != nil {
		t.Fatalf("usage = %#v, want nil", response.Usage)
	}
}

func TestPromptPropagatesRunnerError(t *testing.T) {
	runner := &fakeRunner{err: errors.New("dsh exited: boom")}
	agent, _ := newTestAgent(runner)
	sessionID := newTestSession(t, agent)

	if _, err := agent.Prompt(context.Background(), acp.PromptRequest{
		SessionId: sessionID,
		Prompt:    []acp.ContentBlock{acp.TextBlock("hi")},
	}); err == nil || !strings.Contains(err.Error(), "boom") {
		t.Fatalf("err = %v, want wrapped runner error", err)
	}
}

func TestNewSessionRequiresCwd(t *testing.T) {
	agent, _ := newTestAgent(&fakeRunner{})
	if _, err := agent.NewSession(context.Background(), acp.NewSessionRequest{}); err == nil {
		t.Fatal("NewSession without cwd should fail")
	}
}

func TestPromptTextJoinsBlocks(t *testing.T) {
	got := promptText([]acp.ContentBlock{
		acp.TextBlock("第一段"),
		acp.TextBlock("   "),
		acp.TextBlock("第二段"),
	})
	if got != "第一段\n\n第二段" {
		t.Fatalf("promptText = %q", got)
	}
}

type brokenCatalogRunner struct{ fakeRunner }

func (*brokenCatalogRunner) DumpConfig(context.Context) (string, error) {
	return "", errors.New("permission denied writing provider patch")
}
func TestNewSessionReportsCatalogFailure(t *testing.T) {
	agent := NewAgent(&brokenCatalogRunner{})
	_, err := agent.NewSession(context.Background(), acp.NewSessionRequest{Cwd: t.TempDir()})
	if err == nil || !strings.Contains(err.Error(), "permission denied") {
		t.Fatalf("catalog failure was hidden: %v", err)
	}
	if len(agent.sessions) != 0 {
		t.Fatal("failed probe created a usable session")
	}
}
