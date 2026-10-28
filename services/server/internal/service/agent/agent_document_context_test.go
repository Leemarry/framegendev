package agent

import (
	"context"
	"errors"
	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
	"testing"
)

func TestHydrateWorkspaceDocumentContext(t *testing.T) {
	for _, tc := range []struct {
		name    string
		request AgentMessageRequest
		fail    bool
	}{
		{name: "automation without documents", request: AgentMessageRequest{ProjectID: "p"}},
		{name: "active unsaved document wins", request: AgentMessageRequest{ProjectID: "p", Document: &AgentDocumentContext{ID: "char", Content: "unsaved"}, Documents: []AgentDocumentContext{{ID: "char", Content: "old"}, {ID: "char", Content: "duplicate"}}}},
		{name: "read error is explicit even with partial context", request: AgentMessageRequest{ProjectID: "p", Document: &AgentDocumentContext{ID: "story"}}, fail: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			store := runtimeTestDocumentStore{documents: []mediamcp.WorkspaceDocument{{ID: "char", Category: "character", Content: "## Hero"}, {ID: "scene", Category: "scene", Content: "## Room"}}}
			if tc.fail {
				store.err = errors.New("read failed")
			}
			runtime := NewAgentRuntime(store, nil, nil, nil, AgentRuntimeConfig{})
			defer runtime.Close()
			got, err := runtime.hydrateWorkspaceDocumentContext(tc.request)
			if tc.fail {
				if err == nil {
					t.Fatal("expected context error")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if len(got.Documents) != 2 {
				t.Fatalf("documents=%#v", got.Documents)
			}
			if tc.request.Document != nil && got.Documents[0].Content != "unsaved" {
				t.Fatal("lost active unsaved content")
			}
		})
	}
}

type captureDocumentContextRunner struct{ requests chan AgentRunRequest }

func (r captureDocumentContextRunner) Run(_ context.Context, request AgentRunRequest, _ func(AgentEvent)) (AgentRunResult, error) {
	r.requests <- request
	return AgentRunResult{}, nil
}

func TestAgentRuntimeHydratesBeforeRunner(t *testing.T) {
	sessions := NewSessionService(nil)
	sessions.Create("s", "p")
	requests := make(chan AgentRunRequest, 1)
	events := make(chan AgentEvent, 32)
	runtime := NewAgentRuntime(runtimeTestDocumentStore{dir: t.TempDir(), documents: []mediamcp.WorkspaceDocument{{ID: "char", Category: "character", Content: "## Hero"}}}, sessions, captureDocumentContextRunner{requests}, func(e AgentEvent) { events <- e }, AgentRuntimeConfig{})
	defer runtime.Close()
	if _, _, err := runtime.SubmitAgentMessage(AgentMessageRequest{SessionID: "s", ProjectID: "p", Prompt: "分镜"}); err != nil {
		t.Fatal(err)
	}
	waitForAgentEvent(t, events, "agent.run.completed")
	request := <-requests
	if len(request.Documents) != 1 || request.Documents[0].ID != "char" {
		t.Fatalf("runner context=%#v", request.Documents)
	}
}
