package dshacp

import (
	"encoding/json"
	"strings"

	acp "github.com/coder/acp-go-sdk"
)

// Event type names emitted by `dsh --profile headless --json`.
const (
	EventTypeSession    = "session"
	EventTypeStatus     = "status"
	EventTypeText       = "text"
	EventTypeToolCall   = "tool_call"
	EventTypeToolResult = "tool_result"
	EventTypeFinal      = "final"
)

// maxToolContentChars bounds how much tool output is forwarded to the client.
const maxToolContentChars = 4000

// Event is one newline-delimited event from the DSH headless runner.
type Event struct {
	Type      string          `json:"type"`
	SessionID string          `json:"sessionId"`
	Text      string          `json:"text"`
	CallID    string          `json:"callId"`
	Tool      string          `json:"tool"`
	Input     json.RawMessage `json:"input"`
	Status    string          `json:"status"`
	Result    json.RawMessage `json:"result"`
	Phase     string          `json:"phase"`
	Usage     *EventUsage     `json:"usage"`
}

// EventUsage carries token accounting reported at the end of one DSH step.
type EventUsage struct {
	InputTokens  int `json:"inputTokens"`
	OutputTokens int `json:"outputTokens"`
	TotalTokens  int `json:"totalTokens"`
}

// MapEvent converts one DSH event into an ACP session update.
// The second return value reports whether the event should be forwarded to the client.
func MapEvent(event Event) (acp.SessionUpdate, bool) {
	switch event.Type {
	case EventTypeText:
		if strings.TrimSpace(event.Text) == "" {
			return acp.SessionUpdate{}, false
		}
		return acp.UpdateAgentMessageText(event.Text), true
	case EventTypeToolCall:
		if strings.TrimSpace(event.CallID) == "" {
			return acp.SessionUpdate{}, false
		}
		return startToolCall(event), true
	case EventTypeToolResult:
		if strings.TrimSpace(event.CallID) == "" {
			return acp.SessionUpdate{}, false
		}
		return finishToolCall(event), true
	default:
		return acp.SessionUpdate{}, false
	}
}

func startToolCall(event Event) acp.SessionUpdate {
	options := []acp.ToolCallStartOpt{
		acp.WithStartKind(ToolKindFor(event.Tool)),
		acp.WithStartStatus(acp.ToolCallStatusInProgress),
	}
	if input := rawInput(event.Input); input != nil {
		options = append(options, acp.WithStartRawInput(input))
	}
	return acp.StartToolCall(acp.ToolCallId(event.CallID), toolCallTitle(event), options...)
}

func finishToolCall(event Event) acp.SessionUpdate {
	options := []acp.ToolCallUpdateOpt{acp.WithUpdateStatus(toolCallStatus(event.Status))}
	if text := resultText(event.Result); text != "" {
		options = append(options, acp.WithUpdateContent([]acp.ToolCallContent{
			acp.ToolContent(acp.TextBlock(text)),
		}))
	}
	return acp.UpdateToolCall(acp.ToolCallId(event.CallID), options...)
}

// ToolKindFor maps a DSH tool name onto the ACP tool kind used for UI treatment.
func ToolKindFor(tool string) acp.ToolKind {
	name := strings.ToLower(strings.TrimSpace(tool))
	name = strings.TrimPrefix(name, "tool-")
	switch name {
	case "read", "cat", "view", "open":
		return acp.ToolKindRead
	case "write", "edit", "apply_patch", "patch", "str_replace", "create":
		return acp.ToolKindEdit
	case "delete", "remove", "rm":
		return acp.ToolKindDelete
	case "move", "rename", "mv":
		return acp.ToolKindMove
	case "grep", "search", "find", "glob", "fs-search":
		return acp.ToolKindSearch
	case "bash", "pwsh", "powershell", "shell", "exec", "run", "jobs":
		return acp.ToolKindExecute
	case "web", "web-fetch", "web_fetch", "fetch", "web-search", "web_search", "web-fetch-http":
		return acp.ToolKindFetch
	case "think", "plan", "todo":
		return acp.ToolKindThink
	default:
		return acp.ToolKindOther
	}
}

// titleKeys lists DSH tool input fields worth surfacing in a tool call title, in priority order.
var titleKeys = []string{"file_path", "path", "command", "cmd", "query", "pattern", "url", "name"}

func toolCallTitle(event Event) string {
	label := strings.TrimSpace(event.Tool)
	if label == "" {
		label = "tool"
	}
	input := rawInput(event.Input)
	fields, ok := input.(map[string]any)
	if !ok {
		return label
	}
	for _, key := range titleKeys {
		value, ok := fields[key].(string)
		if !ok || strings.TrimSpace(value) == "" {
			continue
		}
		return label + ": " + truncateText(collapseWhitespace(value), 120)
	}
	return label
}

func rawInput(raw json.RawMessage) any {
	if len(raw) == 0 {
		return nil
	}
	var value any
	if err := json.Unmarshal(raw, &value); err != nil {
		return nil
	}
	return value
}

func resultText(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var text string
	if err := json.Unmarshal(raw, &text); err == nil {
		return truncateText(text, maxToolContentChars)
	}
	return truncateText(string(raw), maxToolContentChars)
}

func toolCallStatus(status string) acp.ToolCallStatus {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "", "completed", "ok", "success", "succeeded":
		return acp.ToolCallStatusCompleted
	default:
		return acp.ToolCallStatusFailed
	}
}

func collapseWhitespace(value string) string {
	return strings.Join(strings.Fields(value), " ")
}

// truncateText shortens value to limit characters (not bytes, so multi-byte
// CJK output is never cut mid-rune) and marks the cut with an ellipsis.
func truncateText(value string, limit int) string {
	if limit <= 0 {
		return value
	}
	runes := []rune(value)
	if len(runes) <= limit {
		return value
	}
	return string(runes[:limit]) + "…"
}
