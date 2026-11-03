package agent

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type incompleteSOPRunner struct{}

func (incompleteSOPRunner) Run(_ context.Context, request AgentRunRequest, _ func(AgentEvent)) (AgentRunResult, error) {
	if err := os.MkdirAll(filepath.Join(request.WorkingDir, "SOP", "new"), 0755); err != nil {
		return AgentRunResult{}, err
	}
	return AgentRunResult{Message: "已完成", MessageItemID: "model-answer"}, nil
}

func TestSOPReconciliationIsPublishedAfterModelAnswer(t *testing.T) {
	sessions := NewSessionService(nil)
	sessions.Create("s", "p")
	events := make(chan AgentEvent, 32)
	runtime := NewAgentRuntime(runtimeTestDocumentStore{dir: t.TempDir()}, sessions, incompleteSOPRunner{}, func(e AgentEvent) { events <- e }, AgentRuntimeConfig{})
	defer runtime.Close()
	if _, _, err := runtime.SubmitAgentMessage(AgentMessageRequest{SessionID: "s", ProjectID: "p", Prompt: "/sop"}); err != nil {
		t.Fatal(err)
	}
	var messages []AgentEvent
	for {
		var e AgentEvent
		select {
		case e = <-events:
		case <-time.After(10 * time.Second):
			t.Fatal("missing terminal event")
		}
		if e.Type == "agent.message.completed" {
			messages = append(messages, e)
		}
		if e.Type == "agent.run.completed" {
			break
		}
	}
	if len(messages) != 2 || messages[0].Content != "已完成" || !strings.Contains(messages[1].Content, "未完成") || messages[0].ItemID == messages[1].ItemID {
		t.Fatalf("messages = %+v", messages)
	}
}

func TestReconcileSOPRunDetectsNewIncompleteTask(t *testing.T) {
	dir := t.TempDir()
	before, err := snapshotSOP(dir)
	if err != nil {
		t.Fatal(err)
	}
	if got := reconcileSOPRun(dir, before, nil, "普通任务"); got != "" {
		t.Fatal(got)
	}
	if err := os.MkdirAll(filepath.Join(dir, "SOP", "new"), 0755); err != nil {
		t.Fatal(err)
	}
	if got := reconcileSOPRun(dir, before, nil, ""); !strings.Contains(got, "spec.md") {
		t.Fatal(got)
	}
	if got := reconcileSOPRun(dir, before, nil, "/sop"); !strings.Contains(got, "未完成") {
		t.Fatal(got)
	}
}
