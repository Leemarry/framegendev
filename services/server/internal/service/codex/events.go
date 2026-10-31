package codex

import (
	"encoding/json"
	"fmt"
	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/codexapp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/agent"
	"strings"
)

type projection struct {
	threadID, turnID, final, finalID string
	publish                          func(agent.AgentEvent)
	phases                           map[string]string
	thoughts                         map[string]string
	texts                            map[string]string
	streamed                         bool
}

func newProjection(threadID, turnID string, publish func(agent.AgentEvent)) *projection {
	return &projection{threadID: threadID, turnID: turnID, publish: publish, phases: map[string]string{}, thoughts: map[string]string{}, texts: map[string]string{}}
}
func (p *projection) emit(e agent.AgentEvent) { e.TurnID = p.turnID; p.publish(e) }
func (p *projection) accept(m codexapp.Message) (bool, error) {
	switch m.Method {
	case "item/agentMessage/delta", "item/reasoning/summaryTextDelta", "item/reasoning/textDelta", "turn/plan/updated", "item/started", "item/completed", "turn/completed":
	default:
		// Other notifications have different schemas (MCP startup errors are strings).
		return false, nil
	}
	var n struct {
		ThreadID string
		TurnID   string
		ItemID   string
		Delta    string
		Item     json.RawMessage
		Plan     []struct {
			Step   string
			Status string
		}
		Turn struct {
			ID     string
			Status string
			Error  *struct{ Message string }
		}
	}
	if len(m.Params) == 0 {
		return false, nil
	}
	if err := json.Unmarshal(m.Params, &n); err != nil {
		return false, fmt.Errorf("读取 Codex 事件失败: %w", err)
	}
	if n.ThreadID != "" && n.ThreadID != p.threadID {
		return false, nil
	}
	if n.TurnID != "" && n.TurnID != p.turnID {
		return false, nil
	}
	switch m.Method {
	case "item/agentMessage/delta":
		p.texts[n.ItemID] += n.Delta
		p.streamed = true
		p.emit(agent.AgentEvent{Type: "agent.message.delta", ItemID: n.ItemID, Phase: agent.AgentMessagePhase(p.phases[n.ItemID]), Delta: n.Delta, Message: n.Delta})
	case "item/reasoning/summaryTextDelta", "item/reasoning/textDelta":
		p.thoughts[n.ItemID] += n.Delta
	case "turn/plan/updated":
		plan := []agent.AgentACPPlanEntry{}
		for _, step := range n.Plan {
			plan = append(plan, agent.AgentACPPlanEntry{Content: step.Step, Status: step.Status})
		}
		p.emit(agent.AgentEvent{Type: "agent.acp", ACP: &agent.AgentACPEvent{Kind: "plan", Plan: plan}})
	case "item/started", "item/completed":
		var item struct {
			ID               string
			Type             string
			Text             string
			Phase            string
			Status           string
			Command          string
			Server           string
			Tool             string
			Arguments        json.RawMessage
			Result           json.RawMessage
			AggregatedOutput string
			Changes          json.RawMessage
		}
		if err := json.Unmarshal(n.Item, &item); err != nil {
			return false, err
		}
		complete := m.Method == "item/completed"
		switch item.Type {
		case "agentMessage":
			p.phases[item.ID] = item.Phase
			if complete {
				if item.Phase == "commentary" {
					p.emit(agent.AgentEvent{Type: "agent.message.completed", ItemID: item.ID, Phase: agent.AgentMessagePhaseCommentary, Content: item.Text, Message: item.Text})
				} else {
					p.final = item.Text
					p.finalID = item.ID
				}
			}
		case "reasoning":
			if complete && p.thoughts[item.ID] != "" {
				if len(item.Arguments) == 0 {
					item.Arguments = n.Item
				}
				if complete && len(item.Result) == 0 {
					item.Result = n.Item
				}
				p.emit(agent.AgentEvent{Type: "agent.acp", ItemID: item.ID, ACP: &agent.AgentACPEvent{Kind: "thought", Thought: p.thoughts[item.ID]}})
				delete(p.thoughts, item.ID)
			}
		default:
			if !isToolItem(item.Type) {
				break
			}
			title := item.Command
			if title == "" {
				title = strings.Trim(item.Server+" "+item.Tool, " ")
			}
			if title == "" {
				title = item.Type
			}
			kind, status := "toolCall", "in_progress"
			if complete {
				kind = "toolCallUpdate"
				status = "completed"
				if item.Status == "failed" {
					status = "failed"
				}
			}
			toolKind := "other"
			if item.Type == "commandExecution" {
				toolKind = "execute"
			}
			if item.Type == "fileChange" {
				toolKind = "edit"
			}
			content := []agent.AgentACPContentBlock{}
			if item.AggregatedOutput != "" {
				content = append(content, agent.AgentACPContentBlock{Type: "terminal", Text: item.AggregatedOutput})
			}
			if len(item.Arguments) == 0 {
				item.Arguments = n.Item
			}
			if complete && len(item.Result) == 0 {
				item.Result = n.Item
			}
			p.emit(agent.AgentEvent{Type: "agent.acp", ItemID: item.ID, ACP: &agent.AgentACPEvent{Kind: kind, ToolCallID: item.ID, Title: title, ToolKind: toolKind, Status: status, RawInput: item.Arguments, RawOutput: item.Result, Content: content}})
		}
	case "turn/completed":
		if n.Turn.ID != p.turnID {
			return false, nil
		}
		if n.Turn.Status != "completed" {
			detail := n.Turn.Status
			if n.Turn.Error != nil {
				detail = codexapp.SafeMessage(n.Turn.Error.Message)
			}
			return false, fmt.Errorf("Codex 任务未完成: %s", detail)
		}
		if p.final == "" {
			for id, text := range p.texts {
				if p.phases[id] != "commentary" {
					p.final = text
					p.finalID = id
				}
			}
		}
		if strings.TrimSpace(p.final) == "" {
			return false, fmt.Errorf("Codex 任务结束但未返回答复；不会自动重发")
		}
		return true, nil
	}
	return false, nil
}
func isToolItem(kind string) bool {
	switch kind {
	case "commandExecution", "fileChange", "mcpToolCall", "dynamicToolCall", "webSearch", "imageView", "imageGeneration", "collabAgentToolCall":
		return true
	}
	return false
}
