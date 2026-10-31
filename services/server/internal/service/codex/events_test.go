package codex

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/codexapp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/agent"
)

func TestNativeIgnoresUnrelatedNotificationSchemas(t *testing.T) {
	p := newProjection("thread", "turn", func(agent.AgentEvent) {})
	for _, m := range []codexapp.Message{
		{Method: "mcpServer/startupStatus/updated", Params: json.RawMessage(`{"error":"optional server unavailable"}`)},
		{Method: "thread/tokenUsage/updated", Params: json.RawMessage(`{"turn":"unrelated schema"}`)},
	} {
		if done, err := p.accept(m); done || err != nil {
			t.Fatalf("unrelated notification aborted turn: %v", err)
		}
	}
}

func TestNativeEmptyCompletionIsNotSuccess(t *testing.T) {
	p := newProjection("thread", "turn", func(agent.AgentEvent) {})
	done, err := p.accept(message("turn/completed", map[string]any{"threadId": "thread", "turn": map[string]string{"id": "turn", "status": "completed"}}))
	if done || err == nil {
		t.Fatal("empty result accepted as success")
	}
}

func TestNativeResetOverrideRebuildsWithSavedHistory(t *testing.T) {
	f := &fakeConnection{messages: completedMessages()}
	r := runnerFixture(f)
	req := agent.AgentRunRequest{RunID: "r", Model: agent.AgentACPConfigSelection{Value: "explicit-model"}}
	first, err := r.Run(context.Background(), req, func(agent.AgentEvent) {})
	if err != nil {
		t.Fatal(err)
	}
	req.CodexThreadID = first.CodexThreadID
	req.CodexFingerprint = first.CodexFingerprint
	req.Model.Value = "local-default"
	next := &fakeConnection{messages: completedMessages()}
	r.start = func(context.Context, codexapp.Launch) (Connection, error) { return next, nil }
	if _, err = r.Run(context.Background(), req, func(agent.AgentEvent) {}); err != nil {
		t.Fatal(err)
	}
	if count(next.calls, "thread/resume") != 0 || count(next.calls, "thread/start") != 1 {
		t.Fatal("default reused thread with explicit override")
	}
	if _, ok := next.params["thread/start"]["model"]; ok {
		t.Fatal("default model overridden")
	}
}
