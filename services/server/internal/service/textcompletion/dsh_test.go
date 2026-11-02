package textcompletion

import (
	"context"
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/services/server/internal/service/dshacp"
)

type fakeRunner struct {
	events  []dshacp.Event
	err     error
	request dshacp.RunRequest
	calls   int
	// cwdExists records whether the working directory was usable when the turn
	// started, so the test can prove the turn is isolated from the project.
	cwdExists bool
}

func (runner *fakeRunner) Run(_ context.Context, request dshacp.RunRequest, handle dshacp.EventHandler) (dshacp.RunOutcome, error) {
	runner.calls++
	runner.request = request
	if info, err := os.Stat(request.Cwd); err == nil && info.IsDir() {
		runner.cwdExists = true
	}
	if runner.err != nil {
		return dshacp.RunOutcome{}, runner.err
	}
	for _, event := range runner.events {
		if handle != nil {
			if handleErr := handle(event); handleErr != nil {
				return dshacp.RunOutcome{}, handleErr
			}
		}
	}
	return dshacp.RunOutcome{SessionID: "session-1", Events: len(runner.events)}, nil
}

func TestDSHBackendJoinsStreamedText(t *testing.T) {
	runner := &fakeRunner{events: []dshacp.Event{
		{Type: dshacp.EventTypeSession, SessionID: "session-1"},
		{Type: dshacp.EventTypeText, Text: "优化后"},
		{Type: dshacp.EventTypeText, Text: "的提示词"},
	}}
	backend := NewDSHBackend(runner, "")

	result, err := backend.Complete(context.Background(), Request{Prompt: "原始提示词"})
	if err != nil {
		t.Fatalf("Complete() error = %v", err)
	}
	if result.Text != "优化后的提示词" || result.Executor != ExecutorDSH {
		t.Fatalf("Complete() = %#v", result)
	}
	if !runner.cwdExists {
		t.Fatalf("run used an unusable working directory %q", runner.request.Cwd)
	}
}

func TestDSHBackendPrefersFinalEvent(t *testing.T) {
	runner := &fakeRunner{events: []dshacp.Event{
		{Type: dshacp.EventTypeText, Text: "thinking out loud"},
		{Type: dshacp.EventTypeFinal, Text: "最终答案"},
	}}
	result, err := NewDSHBackend(runner, "").Complete(context.Background(), Request{Prompt: "原始提示词"})
	if err != nil {
		t.Fatalf("Complete() error = %v", err)
	}
	if result.Text != "最终答案" {
		t.Fatalf("Complete() text = %q, want the final event text", result.Text)
	}
}

func TestDSHBackendInlinesInstructionsAheadOfPrompt(t *testing.T) {
	runner := &fakeRunner{events: []dshacp.Event{{Type: dshacp.EventTypeText, Text: "ok"}}}
	if _, err := NewDSHBackend(runner, "").Complete(context.Background(), Request{
		Prompt:            "改写这段提示词",
		SystemInstruction: "只返回改写结果",
	}); err != nil {
		t.Fatalf("Complete() error = %v", err)
	}

	task := runner.request.Task
	// The harness CLI has no instruction channel, so both the utility contract
	// and the caller's instruction must travel inside the task text, in order.
	instruction := strings.Index(task, "只返回改写结果")
	prompt := strings.Index(task, "改写这段提示词")
	if !strings.Contains(task, "text-only utility task") || instruction < 0 || prompt < 0 {
		t.Fatalf("task text = %q", task)
	}
	if instruction > prompt {
		t.Fatalf("instruction must precede the prompt: %q", task)
	}
}

func TestDSHBackendReportsFailures(t *testing.T) {
	tests := []struct {
		name    string
		runner  *fakeRunner
		request Request
		wantErr string
	}{
		{
			name:    "missing prompt",
			runner:  &fakeRunner{},
			request: Request{Prompt: "  "},
			wantErr: "prompt is required",
		},
		{
			name:    "runner failure",
			runner:  &fakeRunner{err: errors.New("dsh exited: exit status 1")},
			request: Request{Prompt: "原始提示词"},
			wantErr: "running DeepSeek Harness text turn",
		},
		{
			name:    "no text",
			runner:  &fakeRunner{events: []dshacp.Event{{Type: dshacp.EventTypeSession}}},
			request: Request{Prompt: "原始提示词"},
			wantErr: "completed without text",
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			_, err := NewDSHBackend(test.runner, "").Complete(context.Background(), test.request)
			if err == nil || !strings.Contains(err.Error(), test.wantErr) {
				t.Fatalf("Complete() error = %v, want %q", err, test.wantErr)
			}
		})
	}
}

func TestDSHBackendRequiresRunner(t *testing.T) {
	_, err := NewDSHBackend(nil, "").Complete(context.Background(), Request{Prompt: "原始提示词"})
	if !errors.Is(err, ErrUnavailable) {
		t.Fatalf("Complete() error = %v, want ErrUnavailable", err)
	}
}

func TestDSHBackendUsesSelectedProviderAndModel(t *testing.T) {
	runner := &fakeRunner{events: []dshacp.Event{{Type: dshacp.EventTypeText, Text: "ok"}}}
	_, err := NewDSHBackend(runner, "").Complete(context.Background(), Request{Prompt: "rewrite", Model: "chosen-relay/chosen-model"})
	if err != nil {
		t.Fatal(err)
	}
	if runner.request.ModelProvider != "chosen-relay" || runner.request.Model != "chosen-model" {
		t.Fatalf("wrong selected route: %#v", runner.request)
	}
}
