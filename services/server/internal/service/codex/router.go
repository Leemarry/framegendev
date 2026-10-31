package codex

import (
	"context"
	"fmt"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/agent"
	"strings"
)

// Router dispatches native Codex and existing ACP backends through the same application interface.
type Router struct {
	Native *Runner
	Legacy agent.AgentRunner
	Active func() string
}

func (r *Router) selected() agent.AgentRunner {
	if r.Active() == "codex" {
		return r.Native
	}
	return r.Legacy
}

// Run selects the backend once; switching settings never redirects an in-flight turn.
func (r *Router) Run(ctx context.Context, req agent.AgentRunRequest, publish func(agent.AgentEvent)) (agent.AgentRunResult, error) {
	return r.selected().Run(ctx, req, publish)
}

// InspectSessionConfig delegates native or ACP model and permission discovery.
func (r *Router) InspectSessionConfig(ctx context.Context, projectID, cwd string) (agent.AgentRuntimeConfigResponse, error) {
	if probe, ok := r.selected().(interface {
		InspectSessionConfig(context.Context, string, string) (agent.AgentRuntimeConfigResponse, error)
	}); ok {
		return probe.InspectSessionConfig(ctx, projectID, cwd)
	}
	return agent.AgentRuntimeConfigResponse{}, fmt.Errorf("当前 Agent 不支持配置检测")
}

// ResolvePermission routes by request identity, independently of the currently selected backend.
func (r *Router) ResolvePermission(sessionID, requestID, optionID string, cancelled bool) error {
	if strings.HasPrefix(requestID, "codex:") {
		return r.Native.ResolvePermission(sessionID, requestID, optionID, cancelled)
	}
	if target, ok := r.Legacy.(agent.AgentPermissionResolver); ok {
		return target.ResolvePermission(sessionID, requestID, optionID, cancelled)
	}
	return fmt.Errorf("permission request not found")
}

// PendingPermissions includes both runtimes during backend transitions.
func (r *Router) PendingPermissions(sessionID string) []agent.AgentACPPermissionRequest {
	out := r.Native.PendingPermissions(sessionID)
	if target, ok := r.Legacy.(agent.AgentPendingPermissionProvider); ok {
		out = append(out, target.PendingPermissions(sessionID)...)
	}
	return out
}

// PendingPermissionEntries preserves pending approvals across backend selection changes.
func (r *Router) PendingPermissionEntries() []agent.AgentPendingPermissionEntry {
	out := r.Native.PendingPermissionEntries()
	if target, ok := r.Legacy.(agent.AgentPendingPermissionLister); ok {
		out = append(out, target.PendingPermissionEntries()...)
	}
	return out
}

// Close shuts down all processes owned by both runtimes.
func (r *Router) Close() error {
	_ = r.Native.Close()
	if target, ok := r.Legacy.(agent.AgentRunnerCloser); ok {
		return target.Close()
	}
	return nil
}
