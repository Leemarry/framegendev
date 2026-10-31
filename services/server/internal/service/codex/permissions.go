package codex

import (
	"encoding/json"
	"fmt"
	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/codexapp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/agent"
	"strings"
	"time"
)

type permission struct {
	connection Connection
	nativeID   json.RawMessage
	method     string
	requested  json.RawMessage
	runID      string
	entry      agent.AgentPendingPermissionEntry
	publish    func(agent.AgentEvent)
}

func (r *Runner) request(c Connection, req agent.AgentRunRequest, m codexapp.Message, publish func(agent.AgentEvent)) error {
	switch m.Method {
	case "item/commandExecution/requestApproval", "item/fileChange/requestApproval", "item/permissions/requestApproval":
	default:
		return c.Reject(m.ID, "此客户端尚不支持该交互，请使用项目内的提问工具。")
	}
	var p struct {
		ThreadID    string
		TurnID      string
		ItemID      string
		Reason      string
		Command     string
		Permissions json.RawMessage
	}
	if err := json.Unmarshal(m.Params, &p); err != nil {
		return err
	}
	id := "codex:" + req.RunID + ":" + string(m.ID)
	title := p.Command
	if title == "" {
		title = p.Reason
	}
	if title == "" {
		title = "Codex 请求操作权限"
	}
	request := agent.AgentACPPermissionRequest{RequestID: id, ToolCall: &agent.AgentACPToolCallSummary{ID: p.ItemID, Title: title, Kind: "execute", Status: "pending"}, CreatedAt: time.Now().UTC().Format(time.RFC3339Nano), Options: []agent.AgentACPPermissionOption{{OptionID: "accept", Kind: "allow_once", Name: "允许本次"}, {OptionID: "decline", Kind: "reject_once", Name: "拒绝"}}}
	r.mu.Lock()
	r.pending[id] = &permission{connection: c, nativeID: m.ID, method: m.Method, requested: p.Permissions, runID: req.RunID, entry: agent.AgentPendingPermissionEntry{ProjectID: req.ProjectID, SessionID: req.SessionID, Request: request}, publish: publish}
	r.mu.Unlock()
	publish(agent.AgentEvent{Type: "agent.acp", TurnID: p.TurnID, ItemID: p.ItemID, ACP: &agent.AgentACPEvent{Kind: "permissionRequest", PermissionRequest: &request}})
	return nil
}

// ResolvePermission answers exactly the matching session's pending native request.
func (r *Runner) ResolvePermission(sessionID, requestID, optionID string, cancelled bool) error {
	if optionID != "accept" && optionID != "decline" && !cancelled {
		return fmt.Errorf("无效的权限选项")
	}
	r.mu.Lock()
	p, ok := r.pending[requestID]
	if !ok || p.entry.SessionID != sessionID {
		r.mu.Unlock()
		return fmt.Errorf("permission request not found")
	}
	decision := optionID
	if cancelled {
		decision = "cancel"
	}
	response := map[string]any{"decision": decision}
	if strings.Contains(p.method, "permissions/") {
		granted := json.RawMessage("{}")
		if decision == "accept" && len(p.requested) > 0 {
			granted = p.requested
		}
		response = map[string]any{"permissions": granted, "scope": "turn"}
	}
	err := p.connection.Respond(p.nativeID, response)
	if err == nil {
		delete(r.pending, requestID)
	}
	r.mu.Unlock()
	if err == nil {
		p.publish(agent.AgentEvent{Type: "agent.acp", ACP: &agent.AgentACPEvent{Kind: "permissionResolved", PermissionRequest: &p.entry.Request, Status: decision}})
	}
	return err
}

// PendingPermissions returns pending approvals for a single application session.
func (r *Runner) PendingPermissions(sessionID string) []agent.AgentACPPermissionRequest {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := []agent.AgentACPPermissionRequest{}
	for _, p := range r.pending {
		if p.entry.SessionID == sessionID {
			out = append(out, p.entry.Request)
		}
	}
	return out
}

// PendingPermissionEntries returns scoped approvals for the attention feed.
func (r *Runner) PendingPermissionEntries() []agent.AgentPendingPermissionEntry {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := []agent.AgentPendingPermissionEntry{}
	for _, p := range r.pending {
		out = append(out, p.entry)
	}
	return out
}
