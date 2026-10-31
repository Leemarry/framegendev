package agent

import (
	"context"
	"strings"

	"github.com/mediago-dev/mediago-drama/services/server/internal/service/dshacp"
)

// AgentBackendCheck is one item of a backend self-check.
type AgentBackendCheck struct {
	Name   string `json:"name"`
	Status string `json:"status"`
	Detail string `json:"detail"`
	Hint   string `json:"hint,omitempty"`
}

// AgentBackendHealth is the self-check result for one backend.
type AgentBackendHealth struct {
	ID      string              `json:"id"`
	State   string              `json:"state"`
	Summary string              `json:"summary"`
	Checks  []AgentBackendCheck `json:"checks,omitempty"`
}

// SetDSHConfig records where the local DeepSeek Harness lives so the backend
// can be self-checked. It mirrors the values handed to the adapter process, so
// the check and the real runs never disagree.
func (store *AgentBackendService) SetDSHConfig(command, profile, home string) {
	if store == nil {
		return
	}
	store.mu.Lock()
	defer store.mu.Unlock()
	store.dshCommand = strings.TrimSpace(command)
	store.dshProfile = strings.TrimSpace(profile)
	store.dshHome = strings.TrimSpace(home)
}

// Health runs a self-check for one backend. Backends without a self-check
// implementation report state "unsupported" instead of pretending to be fine.
func (store *AgentBackendService) Health(ctx context.Context, id string) AgentBackendHealth {
	id = strings.TrimSpace(id)
	if store == nil {
		return AgentBackendHealth{ID: id, State: "error", Summary: "后端服务未初始化"}
	}
	store.mu.RLock()
	known := false
	for _, backend := range store.backends {
		if backend.ID == id {
			known = true
			break
		}
	}
	command, profile, home := store.dshCommand, store.dshProfile, store.dshHome
	codexCheck := store.codexHealthCheck
	store.mu.RUnlock()

	if !known {
		return AgentBackendHealth{ID: id, State: "error", Summary: "未配置该后端"}
	}
	if id == "codex" && codexCheck != nil {
		return codexCheck(ctx)
	}
	if id != dshAgentBackendID {
		return AgentBackendHealth{ID: id, State: "unsupported", Summary: "该后端暂不支持自检"}
	}

	report := dshacp.Diagnose(ctx, command, profile, home)
	health := AgentBackendHealth{
		ID:      id,
		State:   report.State,
		Summary: report.Summary,
		Checks:  make([]AgentBackendCheck, 0, len(report.Checks)),
	}
	for _, check := range report.Checks {
		health.Checks = append(health.Checks, AgentBackendCheck{
			Name:   check.Name,
			Status: check.Status,
			Detail: check.Detail,
			Hint:   check.Hint,
		})
	}
	return health
}
