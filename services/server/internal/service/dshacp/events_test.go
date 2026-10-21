package dshacp

import (
	"encoding/json"
	"strings"
	"testing"
	"unicode/utf8"

	acp "github.com/coder/acp-go-sdk"
)

func TestMapEvent(t *testing.T) {
	tests := []struct {
		name        string
		event       Event
		wantForward bool
		check       func(*testing.T, acp.SessionUpdate)
	}{
		{
			name:        "text becomes agent message chunk",
			event:       Event{Type: EventTypeText, Text: "收到。"},
			wantForward: true,
			check: func(t *testing.T, update acp.SessionUpdate) {
				t.Helper()
				if update.AgentMessageChunk == nil {
					t.Fatalf("update = %#v, want agent message chunk", update)
				}
				if update.AgentMessageChunk.Content.Text == nil || update.AgentMessageChunk.Content.Text.Text != "收到。" {
					t.Fatalf("content = %#v, want 收到。", update.AgentMessageChunk.Content)
				}
			},
		},
		{
			name:        "blank text is dropped",
			event:       Event{Type: EventTypeText, Text: "   "},
			wantForward: false,
		},
		{
			name: "tool call becomes started tool call",
			event: Event{
				Type:   EventTypeToolCall,
				CallID: "call_1",
				Tool:   "read",
				Input:  json.RawMessage(`{"file_path":"docs/parity/GAP.md","limit":10}`),
			},
			wantForward: true,
			check: func(t *testing.T, update acp.SessionUpdate) {
				t.Helper()
				if update.ToolCall == nil {
					t.Fatalf("update = %#v, want tool call", update)
				}
				if update.ToolCall.ToolCallId != "call_1" {
					t.Fatalf("tool call id = %q, want call_1", update.ToolCall.ToolCallId)
				}
				if update.ToolCall.Kind != acp.ToolKindRead {
					t.Fatalf("kind = %q, want read", update.ToolCall.Kind)
				}
				if update.ToolCall.Status != acp.ToolCallStatusInProgress {
					t.Fatalf("status = %q, want in_progress", update.ToolCall.Status)
				}
				want := "read: docs/parity/GAP.md"
				if update.ToolCall.Title != want {
					t.Fatalf("title = %q, want %q", update.ToolCall.Title, want)
				}
				input, ok := update.ToolCall.RawInput.(map[string]any)
				if !ok || input["file_path"] != "docs/parity/GAP.md" {
					t.Fatalf("raw input = %#v, want parsed object", update.ToolCall.RawInput)
				}
			},
		},
		{
			name: "completed tool result carries text content",
			event: Event{
				Type:   EventTypeToolResult,
				CallID: "call_1",
				Status: "completed",
				Result: json.RawMessage(`"<content>ok</content>"`),
			},
			wantForward: true,
			check: func(t *testing.T, update acp.SessionUpdate) {
				t.Helper()
				if update.ToolCallUpdate == nil {
					t.Fatalf("update = %#v, want tool call update", update)
				}
				if update.ToolCallUpdate.ToolCallId != "call_1" {
					t.Fatalf("tool call id = %q, want call_1", update.ToolCallUpdate.ToolCallId)
				}
				if update.ToolCallUpdate.Status == nil || *update.ToolCallUpdate.Status != acp.ToolCallStatusCompleted {
					t.Fatalf("status = %v, want completed", update.ToolCallUpdate.Status)
				}
				if len(update.ToolCallUpdate.Content) != 1 {
					t.Fatalf("content = %#v, want 1 block", update.ToolCallUpdate.Content)
				}
				text := update.ToolCallUpdate.Content[0].Content
				if text == nil || text.Content.Text == nil || text.Content.Text.Text != "<content>ok</content>" {
					t.Fatalf("content block = %#v, want tool text", update.ToolCallUpdate.Content[0])
				}
			},
		},
		{
			name:        "failed tool result marks failed",
			event:       Event{Type: EventTypeToolResult, CallID: "call_2", Status: "failed"},
			wantForward: true,
			check: func(t *testing.T, update acp.SessionUpdate) {
				t.Helper()
				if update.ToolCallUpdate == nil || update.ToolCallUpdate.Status == nil {
					t.Fatalf("update = %#v, want tool call update with status", update)
				}
				if *update.ToolCallUpdate.Status != acp.ToolCallStatusFailed {
					t.Fatalf("status = %v, want failed", *update.ToolCallUpdate.Status)
				}
			},
		},
		{
			name:        "status events are not forwarded",
			event:       Event{Type: EventTypeStatus, Phase: "turn_start"},
			wantForward: false,
		},
		{
			name:        "tool events without call id are dropped",
			event:       Event{Type: EventTypeToolCall, Tool: "read"},
			wantForward: false,
		},
	}

	for _, testCase := range tests {
		t.Run(testCase.name, func(t *testing.T) {
			update, forward := MapEvent(testCase.event)
			if forward != testCase.wantForward {
				t.Fatalf("forward = %v, want %v", forward, testCase.wantForward)
			}
			if !forward {
				return
			}
			if testCase.check != nil {
				testCase.check(t, update)
			}
		})
	}
}

func TestToolKindFor(t *testing.T) {
	tests := map[string]acp.ToolKind{
		"read":        acp.ToolKindRead,
		"tool-fs":     acp.ToolKindOther,
		"edit":        acp.ToolKindEdit,
		"grep":        acp.ToolKindSearch,
		"pwsh":        acp.ToolKindExecute,
		"bash":        acp.ToolKindExecute,
		"web_search":  acp.ToolKindFetch,
		"todo":        acp.ToolKindThink,
		"unknown-one": acp.ToolKindOther,
	}
	for tool, want := range tests {
		if got := ToolKindFor(tool); got != want {
			t.Errorf("ToolKindFor(%q) = %q, want %q", tool, got, want)
		}
	}
}

func TestResultTextTruncates(t *testing.T) {
	long := make([]byte, maxToolContentChars+50)
	for index := range long {
		long[index] = 'a'
	}
	raw, err := json.Marshal(string(long))
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	got := resultText(raw)
	if len([]rune(got)) != maxToolContentChars+1 {
		t.Fatalf("runes(resultText) = %d, want %d", len([]rune(got)), maxToolContentChars+1)
	}

	// Multi-byte tool output must not be cut mid-rune.
	cjk := strings.Repeat("画布", maxToolContentChars)
	if got := resultText(json.RawMessage(mustMarshal(t, cjk))); !utf8.ValidString(got) {
		t.Fatal("truncated CJK output is not valid UTF-8")
	}
	if resultText(nil) != "" {
		t.Fatal("resultText(nil) should be empty")
	}
}

func mustMarshal(t *testing.T, value string) string {
	t.Helper()
	raw, err := json.Marshal(value)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	return string(raw)
}
