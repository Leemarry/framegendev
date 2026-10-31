// Package codex adapts native Codex app-server to the existing Agent runtime.
package codex

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/codexapp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/acp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/agent"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/settings"
)

// Connection includes the bidirectional protocol needed for native approval requests.
type Connection interface {
	codexapp.Client
	Respond(json.RawMessage, any) error
	Reject(json.RawMessage, string) error
}

// Runner owns native turns; one process per turn ensures configuration changes apply next turn.
type Runner struct {
	resolve      func(context.Context) (settings.CodexRuntime, error)
	start        func(context.Context, codexapp.Launch) (Connection, error)
	instructions func(agent.AgentRunRequest) string
	recap        acp.SessionRecapBuilder
	mu           sync.Mutex
	active       map[string]Connection
	pending      map[string]*permission
	closed       bool
}

// NewRunner creates a native runtime using shared settings and prompt construction.
func NewRunner(resolve func(context.Context) (settings.CodexRuntime, error), instructions func(agent.AgentRunRequest) string, recap acp.SessionRecapBuilder) *Runner {
	return &Runner{resolve: resolve, instructions: instructions, recap: recap, start: func(ctx context.Context, launch codexapp.Launch) (Connection, error) {
		return codexapp.StartWithOptions(ctx, launch)
	}, active: map[string]Connection{}, pending: map[string]*permission{}}
}

// Run starts or resumes a native thread and submits exactly one turn.
func (r *Runner) Run(ctx context.Context, req agent.AgentRunRequest, publish func(agent.AgentEvent)) (agent.AgentRunResult, error) {
	result := agent.AgentRunResult{}
	if err := ctx.Err(); err != nil {
		return result, err
	}
	runtime, err := r.resolve(ctx)
	if err != nil {
		return result, err
	}
	owner, cancel := context.WithCancel(context.WithoutCancel(ctx))
	defer cancel()
	connection, err := r.start(owner, runtime.Launch)
	if err != nil {
		return result, err
	}
	defer connection.Close()
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return result, fmt.Errorf("Codex runner is closed")
	}
	r.active[req.RunID] = connection
	r.mu.Unlock()
	defer func() {
		r.mu.Lock()
		delete(r.active, req.RunID)
		for key, p := range r.pending {
			if p.runID == req.RunID {
				delete(r.pending, key)
			}
		}
		r.mu.Unlock()
	}()
	instructions := ""
	if r.instructions != nil {
		instructions = r.instructions(req)
	}
	cwd := req.WorkingDir
	if cwd == "" {
		cwd = req.ProjectDir
	}
	if cwd == "" {
		cwd = req.WorkspaceDir
	}
	var effective struct{ Config map[string]any }
	if err = connection.Call(ctx, "config/read", map[string]any{"cwd": cwd, "includeLayers": false}, &effective); err != nil {
		return result, codexapp.Failure("configuration", err)
	}
	// Native config objects contain maps whose wire order varies across processes.
	// Go's JSON encoder sorts keys, so equivalent effective configurations resume.
	configSnapshot, err := json.Marshal(effective.Config)
	if err != nil {
		return result, codexapp.Failure("configuration", err)
	}
	// Rebuild on selection changes so restoring local defaults cannot inherit
	// overrides persisted in the old native thread. Saved history is replayed.
	selection, err := json.Marshal([]agent.AgentACPConfigSelection{req.Model, req.Reasoning, req.Permission, req.Speed})
	if err != nil {
		return result, err
	}
	fingerprint := fmt.Sprintf("%x", sha256.Sum256([]byte(runtime.Fingerprint+"\x00"+cwd+"\x00"+instructions+"\x00"+string(configSnapshot)+"\x00"+string(selection))))
	params := map[string]any{"cwd": cwd, "developerInstructions": instructions, "config": mcpConfig(req), "threadSource": "user"}
	applyPermission(params, req.Permission.Value)
	if model := codexapp.SelectionOverride(req.Model.Value); model != "" {
		params["model"] = model
	}
	var thread struct {
		Thread struct {
			ID string "json:\"id\""
		} "json:\"thread\""
	}
	continuing := req.CodexThreadID != "" && req.CodexFingerprint == fingerprint
	if continuing {
		params["threadId"] = req.CodexThreadID
		delete(params, "threadSource")
		err = connection.Call(ctx, "thread/resume", params, &thread)
		if err != nil {
			if !threadMissing(err) {
				return result, fmt.Errorf("恢复 Codex 会话失败: %w", err)
			}
			continuing = false
		}
	}
	if !continuing {
		delete(params, "threadId")
		params["threadSource"] = "user"
		if err = connection.Call(ctx, "thread/start", params, &thread); err != nil {
			return result, fmt.Errorf("创建 Codex 会话失败: %w", err)
		}
	}
	if thread.Thread.ID == "" {
		return result, fmt.Errorf("Codex 没有返回线程标识")
	}
	result.CodexThreadID = thread.Thread.ID
	result.CodexFingerprint = fingerprint
	if req.BindCodexThread != nil {
		if err = req.BindCodexThread(thread.Thread.ID, fingerprint); err != nil {
			return result, fmt.Errorf("保存 Codex 线程绑定失败（尚未提交任务）: %w", err)
		}
	}
	prompt := acp.BuildACPUserPrompt(req)
	if !continuing && r.recap != nil {
		if recap := strings.TrimSpace(r.recap(ctx, req)); recap != "" {
			prompt = recap + "\n\n" + prompt
			publish(agent.AgentEvent{Type: "agent.acp", Message: "已使用本机 Codex 续接；上下文来自本系统保存的历史。", ACP: &agent.AgentACPEvent{Kind: agent.ACPRuntimeLogKind, Content: []agent.AgentACPContentBlock{{Type: "text", Text: "已使用本机 Codex 续接；上下文来自本系统保存的历史。"}}}})
		}
	}
	input := []map[string]any{{"type": "text", "text": prompt}}
	for _, ref := range req.References {
		if strings.HasPrefix(ref.MIMEType, "image/") && ref.URL != "" {
			input = append(input, map[string]any{"type": "image", "url": ref.URL})
		}
	}
	turnParams := map[string]any{"threadId": thread.Thread.ID, "input": input}
	if model := codexapp.SelectionOverride(req.Model.Value); model != "" {
		turnParams["model"] = model
	}
	if effort := codexapp.SelectionOverride(req.Reasoning.Value); effort != "" {
		turnParams["effort"] = effort
	}
	if tier := strings.TrimSpace(req.Speed.Value); tier != "" && tier != "local-default" {
		turnParams["serviceTier"] = tier
	}
	var started struct {
		Turn struct {
			ID string "json:\"id\""
		} "json:\"turn\""
	}
	if err = connection.Call(ctx, "turn/start", turnParams, &started); err != nil {
		return result, codexapp.Failure("model", err)
	}
	if started.Turn.ID == "" {
		return result, fmt.Errorf("Codex 没有返回任务标识")
	}
	stream := newProjection(thread.Thread.ID, started.Turn.ID, publish)
	for {
		message, readErr := connection.Next(ctx)
		if readErr != nil {
			if ctx.Err() != nil {
				stopCtx, stop := context.WithTimeout(context.Background(), 2*time.Second)
				_ = connection.Call(stopCtx, "turn/interrupt", map[string]string{"threadId": thread.Thread.ID, "turnId": started.Turn.ID}, nil)
				stop()
				return result, ctx.Err()
			}
			return result, fmt.Errorf("Codex 连接中断，任务不会自动重发: %w", readErr)
		}
		if len(message.ID) > 0 && message.Method != "" {
			if err = r.request(connection, req, message, publish); err != nil {
				return result, err
			}
			continue
		}
		done, eventErr := stream.accept(message)
		if eventErr != nil {
			return result, codexapp.Failure("model", eventErr)
		}
		if done {
			response := acp.ParseACPFinalResponse(stream.final, req)
			result.Message = response.Message
			result.MessageItemID = stream.finalID
			result.DocumentProposal = response.ProposedDocument
			result.A2UI = response.A2UI
			result.StreamedMessage = stream.streamed
			return result, nil
		}
	}
}

func threadMissing(err error) bool {
	var rpc *codexapp.RPCError
	if !errors.As(err, &rpc) {
		return false
	}
	text := strings.ToLower(rpc.Message)
	return strings.Contains(text, "thread") && (strings.Contains(text, "not found") || strings.Contains(text, "does not exist") || strings.Contains(text, "no rollout"))
}

func applyPermission(params map[string]any, value string) {
	switch value {
	case "full-access", "fullAccess", "danger-full-access", "yolo":
		params["approvalPolicy"] = "never"
		params["sandbox"] = "danger-full-access"
	case "autoReview", "auto-edit", "agent":
		params["approvalPolicy"] = "on-request"
		params["sandbox"] = "workspace-write"
		params["approvalsReviewer"] = "auto_review"
	case "read-only", "request":
		params["approvalPolicy"] = "on-request"
		params["sandbox"] = "read-only"
	}
}

func mcpConfig(req agent.AgentRunRequest) map[string]any {
	cfg := map[string]any{}
	for _, server := range acp.ResolveDocumentMCPServersForRun(req.WorkspaceDir, req).Servers {
		if h := server.Http; h != nil {
			headers := map[string]string{}
			for _, entry := range h.Headers {
				headers[entry.Name] = entry.Value
			}
			cfg["mcp_servers."+h.Name] = map[string]any{"url": h.Url, "http_headers": headers, "startup_timeout_sec": 20, "tool_timeout_sec": 120}
		}
		if s := server.Stdio; s != nil {
			env := map[string]string{}
			for _, entry := range s.Env {
				env[entry.Name] = entry.Value
			}
			cfg["mcp_servers."+s.Name] = map[string]any{"command": s.Command, "args": s.Args, "env": env, "startup_timeout_sec": 20, "tool_timeout_sec": 120}
		}
	}
	return cfg
}

// Close terminates only native processes owned by this runner.
func (r *Runner) Close() error {
	r.mu.Lock()
	r.closed = true
	active := make([]Connection, 0, len(r.active))
	for _, c := range r.active {
		active = append(active, c)
	}
	r.mu.Unlock()
	for _, c := range active {
		c.Close()
	}
	return nil
}
