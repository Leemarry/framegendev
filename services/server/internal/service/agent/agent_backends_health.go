package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"strings"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/childprocess"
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
	binDir := store.binDir
	codeBuddyPath := store.codeBuddyPath
	codexCheck := store.codexHealthCheck
	store.mu.RUnlock()

	if !known {
		return AgentBackendHealth{ID: id, State: "error", Summary: "未配置该后端"}
	}
	if id == "codex" && codexCheck != nil {
		return codexCheck(ctx)
	}
	if id == codeBuddyBackendID {
		return codeBuddyHealth(ctx, binDir, codeBuddyPath)
	}
	if id != dshAgentBackendID {
		return AgentBackendHealth{ID: id, State: "unsupported", Summary: "该后端暂不支持自检"}
	}

	adapter := resolveDSHAdapter(binDir)
	report := dshacp.Report{State: "error", Summary: "应用适配器不可用"}
	if adapter.err == nil {
		args := append(append([]string{}, adapter.argv[1:]...), "--diagnose")
		cmd := exec.CommandContext(ctx, adapter.argv[0], args...)
		cmd.Env = append(os.Environ(), "MEDIAGO_DSH_CLI="+command, "MEDIAGO_DSH_PROFILE="+profile, "MEDIAGO_DSH_HOME="+home)
		var output bytes.Buffer
		cmd.Stdout = &output
		closeTree, err := childprocess.Start(cmd)
		if err == nil {
			err = cmd.Wait()
			_ = closeTree()
		}
		if err == nil {
			err = json.Unmarshal(output.Bytes(), &report)
		}
		if err != nil {
			report = dshacp.Report{State: "error", Summary: "DeepSeek 适配器自检失败", Checks: []dshacp.Check{{Name: "适配器启动", Status: "error", Detail: err.Error()}}}
		}
	} else {
		// Preserve launcher diagnostics when the application adapter is missing.
		report = dshacp.Diagnose(ctx, command, profile, home)
	}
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
	check := AgentBackendCheck{Name: "应用适配器", Status: "ok", Detail: strings.Join(adapter.argv, " · ")}
	if adapter.err != nil {
		check.Status, check.Detail = "error", adapter.err.Error()
		if health.State != "error" {
			health.Summary = check.Detail
		}
		health.State = "error"
	}
	health.Checks = append(health.Checks, check)
	return health
}

func codeBuddyHealth(ctx context.Context, binDir string, configuredPath string) AgentBackendHealth {
	health := AgentBackendHealth{ID: codeBuddyBackendID, State: "error", Summary: "CodeBuddy CLI 不可用"}
	resolved := resolveCodeBuddy(binDir, configuredPath)
	if resolved.err != nil {
		health.Checks = []AgentBackendCheck{{Name: "程序", Status: "error", Detail: resolved.err.Error(), Hint: "使用下方官方安装指引，安装后点击重新检测；非标准目录可手动指定程序。"}}
		return health
	}
	argv := resolved.argv
	health.Checks = []AgentBackendCheck{{Name: "程序路径", Status: "ok", Detail: strings.Join(argv, " · ")}, {Name: "来源", Status: "ok", Detail: resolved.source}}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	// Version checks never send a model request or verify account entitlement.
	args := make([]string, 0, len(argv))
	for _, arg := range argv[1:] {
		if arg != "--acp" {
			args = append(args, arg)
		}
	}
	args = append(args, "--version")
	cmd := exec.CommandContext(ctx, argv[0], args...)
	output, err := cmd.Output()
	if err != nil {
		health.Checks = append(health.Checks, AgentBackendCheck{Name: "启动", Status: "error", Detail: "程序无法启动或版本检查超时", Hint: "检查 CLI 安装；npm 版本还需安装 Node.js。"})
		return health
	}
	health.State = "ok"
	health.Summary = "程序可用；登录和额度需在实际对话确认"
	health.Checks = append(health.Checks, AgentBackendCheck{Name: "版本", Status: "ok", Detail: strings.TrimSpace(string(output))})
	return health
}
