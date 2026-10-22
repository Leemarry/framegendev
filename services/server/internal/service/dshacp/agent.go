package dshacp

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"strings"
	"sync"

	acp "github.com/coder/acp-go-sdk"
)

// Agent implements the ACP agent side on top of the DSH headless CLI.
type Agent struct {
	runner    CommandRunner
	conn      *acp.AgentSideConnection
	publisher func(context.Context, acp.SessionId, acp.SessionUpdate) error
	mu        sync.Mutex
	sessions  map[acp.SessionId]*sessionState

	catalogOnce  sync.Once
	catalog      []Model
	defaultModel string
	provider     string
}

// sessionState holds the per-ACP-session bookkeeping.
type sessionState struct {
	cwd string
	// mcpServers is the client-provided MCP mount for this session. It is set
	// once at session creation and only read afterwards, so it needs no lock.
	mcpServers []acp.McpServer

	mu           sync.Mutex
	dshSessionID string
	model        string
	cancel       context.CancelFunc
}

// NewAgent creates an ACP agent that delegates turns to the given runner.
func NewAgent(runner CommandRunner) *Agent {
	return &Agent{runner: runner, sessions: map[acp.SessionId]*sessionState{}}
}

// SetAgentConnection attaches the ACP connection used to stream updates.
func (agent *Agent) SetAgentConnection(conn *acp.AgentSideConnection) {
	agent.conn = conn
}

// Initialize negotiates ACP capabilities; prompts are text-only.
//
// McpCapabilities.Http must be advertised: ACP only lets the client send
// McpServer::Http entries when the agent declares support, and MediaGo Drama
// publishes both its document and generation servers over HTTP whenever a bridge
// token exists. Stdio needs no advertisement (every agent supports it).
func (agent *Agent) Initialize(context.Context, acp.InitializeRequest) (acp.InitializeResponse, error) {
	return acp.InitializeResponse{
		ProtocolVersion: acp.ProtocolVersionNumber,
		AgentCapabilities: acp.AgentCapabilities{
			LoadSession: false,
			McpCapabilities: acp.McpCapabilities{
				Http: true,
			},
			PromptCapabilities: acp.PromptCapabilities{
				EmbeddedContext: false,
			},
		},
	}, nil
}

// NewSession records the workspace directory and the client-provided MCP servers
// for a new conversation, then advertises the profile's models so the client can
// show a model picker.
//
// The MCP servers are the whole reason this backend can use MediaGo Drama's
// document and generation tools: DSH has no ACP-native MCP channel, so they are
// re-mounted as dsh-mcp-client profile entries on every turn.
func (agent *Agent) NewSession(ctx context.Context, params acp.NewSessionRequest) (acp.NewSessionResponse, error) {
	cwd := strings.TrimSpace(params.Cwd)
	if cwd == "" {
		return acp.NewSessionResponse{}, fmt.Errorf("session cwd is required")
	}
	sessionID := acp.SessionId("dsh-" + randomID())
	agent.mu.Lock()
	agent.sessions[sessionID] = &sessionState{cwd: cwd, mcpServers: params.McpServers}
	agent.mu.Unlock()
	return acp.NewSessionResponse{
		SessionId:     sessionID,
		ConfigOptions: agent.modelConfigOptions(ctx),
	}, nil
}

// Prompt runs one DSH turn and streams its events back to the client.
func (agent *Agent) Prompt(ctx context.Context, params acp.PromptRequest) (acp.PromptResponse, error) {
	state, ok := agent.session(params.SessionId)
	if !ok {
		return acp.PromptResponse{}, fmt.Errorf("unknown session %s", params.SessionId)
	}
	task := promptText(params.Prompt)
	if task == "" {
		return acp.PromptResponse{}, fmt.Errorf("prompt contains no text content")
	}

	runCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	state.setCancel(cancel)
	defer state.clearCancel(cancel)

	outcome, err := agent.runner.Run(runCtx, RunRequest{
		Cwd:           state.cwd,
		Task:          task,
		SessionID:     state.sessionID(),
		Model:         state.selectedModel(),
		ModelProvider: agent.modelProvider(ctx),
		MCPServers:    state.mcpServers,
	}, func(event Event) error {
		if event.Type == EventTypeSession && strings.TrimSpace(event.SessionID) != "" {
			state.setSessionID(event.SessionID)
		}
		update, forward := MapEvent(event)
		if !forward {
			return nil
		}
		return agent.publish(runCtx, params.SessionId, update)
	})
	if err != nil {
		return acp.PromptResponse{}, err
	}

	response := acp.PromptResponse{StopReason: acp.StopReasonEndTurn}
	if outcome.Cancelled {
		response.StopReason = acp.StopReasonCancelled
	}
	if outcome.Usage.TotalTokens > 0 || outcome.Usage.InputTokens > 0 || outcome.Usage.OutputTokens > 0 {
		usage := outcome.Usage
		response.Usage = &usage
	}
	return response, nil
}

// Cancel stops the running DSH turn for a session.
func (agent *Agent) Cancel(_ context.Context, params acp.CancelNotification) error {
	if state, ok := agent.session(params.SessionId); ok {
		state.cancelRun()
	}
	return nil
}

// CloseSession releases the session bookkeeping and stops any running turn.
func (agent *Agent) CloseSession(_ context.Context, params acp.CloseSessionRequest) (acp.CloseSessionResponse, error) {
	agent.mu.Lock()
	state, ok := agent.sessions[params.SessionId]
	delete(agent.sessions, params.SessionId)
	agent.mu.Unlock()
	if ok {
		state.cancelRun()
	}
	return acp.CloseSessionResponse{}, nil
}

// SetSessionMode accepts mode changes without acting on them.
func (agent *Agent) SetSessionMode(context.Context, acp.SetSessionModeRequest) (acp.SetSessionModeResponse, error) {
	return acp.SetSessionModeResponse{}, nil
}

// SetSessionConfigOption applies a model choice for the session. DSH has no
// per-run model flag, so the choice is stored here and turned into a --patch
// overlay on the next turn.
func (agent *Agent) SetSessionConfigOption(ctx context.Context, params acp.SetSessionConfigOptionRequest) (acp.SetSessionConfigOptionResponse, error) {
	if params.ValueId == nil {
		return acp.SetSessionConfigOptionResponse{}, nil
	}
	request := *params.ValueId
	if string(request.ConfigId) != modelConfigID {
		return acp.SetSessionConfigOptionResponse{}, nil
	}
	state, ok := agent.session(request.SessionId)
	if !ok {
		return acp.SetSessionConfigOptionResponse{}, fmt.Errorf("unknown session %s", request.SessionId)
	}
	model := strings.TrimSpace(string(request.Value))
	if model == "" {
		return acp.SetSessionConfigOptionResponse{}, fmt.Errorf("model value is required")
	}
	models, _ := agent.catalogModels(ctx)
	if len(models) > 0 && !containsModel(models, model) {
		return acp.SetSessionConfigOptionResponse{}, fmt.Errorf("unknown model %q", model)
	}
	state.setSelectedModel(model)
	return acp.SetSessionConfigOptionResponse{ConfigOptions: agent.modelConfigOptionsFor(ctx, model)}, nil
}

// ListSessions reports no resumable sessions; DSH session ids are tracked per ACP session.
func (agent *Agent) ListSessions(context.Context, acp.ListSessionsRequest) (acp.ListSessionsResponse, error) {
	return acp.ListSessionsResponse{}, nil
}

// ResumeSession is unsupported.
func (agent *Agent) ResumeSession(context.Context, acp.ResumeSessionRequest) (acp.ResumeSessionResponse, error) {
	return acp.ResumeSessionResponse{}, fmt.Errorf("resume is not supported by the dsh backend")
}

// Authenticate is a no-op; DSH credentials live in its own profile.
func (agent *Agent) Authenticate(context.Context, acp.AuthenticateRequest) (acp.AuthenticateResponse, error) {
	return acp.AuthenticateResponse{}, nil
}

// Logout is a no-op; DSH credentials are managed outside the product.
func (agent *Agent) Logout(context.Context, acp.LogoutRequest) (acp.LogoutResponse, error) {
	return acp.LogoutResponse{}, nil
}

func (agent *Agent) publish(ctx context.Context, sessionID acp.SessionId, update acp.SessionUpdate) error {
	if agent.publisher != nil {
		return agent.publisher(ctx, sessionID, update)
	}
	if agent.conn == nil {
		return fmt.Errorf("acp connection is not attached")
	}
	return agent.conn.SessionUpdate(ctx, acp.SessionNotification{
		SessionId: sessionID,
		Update:    update,
	})
}

func (agent *Agent) session(id acp.SessionId) (*sessionState, bool) {
	agent.mu.Lock()
	defer agent.mu.Unlock()
	state, ok := agent.sessions[id]
	return state, ok
}

func (state *sessionState) sessionID() string {
	state.mu.Lock()
	defer state.mu.Unlock()
	return state.dshSessionID
}

func (state *sessionState) selectedModel() string {
	state.mu.Lock()
	defer state.mu.Unlock()
	return state.model
}

func (state *sessionState) setSelectedModel(model string) {
	state.mu.Lock()
	state.model = model
	state.mu.Unlock()
}

func (state *sessionState) setSessionID(id string) {
	state.mu.Lock()
	state.dshSessionID = id
	state.mu.Unlock()
}

func (state *sessionState) setCancel(cancel context.CancelFunc) {
	state.mu.Lock()
	state.cancel = cancel
	state.mu.Unlock()
}

func (state *sessionState) clearCancel(cancel context.CancelFunc) {
	state.mu.Lock()
	if state.cancel != nil {
		state.cancel = nil
	}
	state.mu.Unlock()
	cancel()
}

func (state *sessionState) cancelRun() {
	state.mu.Lock()
	cancel := state.cancel
	state.mu.Unlock()
	if cancel != nil {
		cancel()
	}
}

// promptText flattens an ACP prompt into one DSH task string. Text blocks are
// passed through; file references are rewritten into explicit paths that DSH's
// own fs tools can open, so attached files are usable instead of being dropped.
func promptText(blocks []acp.ContentBlock) string {
	parts := make([]string, 0, len(blocks))
	for _, block := range blocks {
		switch {
		case block.Text != nil:
			if text := strings.TrimSpace(block.Text.Text); text != "" {
				parts = append(parts, text)
			}
		case block.ResourceLink != nil:
			if line := resourceLinkLine(*block.ResourceLink); line != "" {
				parts = append(parts, line)
			}
		case block.Resource != nil:
			if line := embeddedResourceText(*block.Resource); line != "" {
				parts = append(parts, line)
			}
		case block.Image != nil:
			parts = append(parts, "（用户附了一张图片，但本后端只能读取文件路径，无法接收内联图片。）")
		}
	}
	return strings.Join(parts, "\n\n")
}

func resourceLinkLine(link acp.ContentBlockResourceLink) string {
	uri := strings.TrimSpace(link.Uri)
	if uri == "" {
		return ""
	}
	label := strings.TrimSpace(link.Name)
	if label == "" {
		label = uri
	}
	return fmt.Sprintf("引用文件：%s（%s）。需要内容时用文件工具直接读取这个路径。", label, uri)
}

func embeddedResourceText(resource acp.ContentBlockResource) string {
	if text := strings.TrimSpace(resource.Resource.TextResourceContents.Text); text != "" {
		return text
	}
	if uri := strings.TrimSpace(resource.Resource.TextResourceContents.Uri); uri != "" {
		return fmt.Sprintf("引用文件：%s。需要内容时用文件工具直接读取这个路径。", uri)
	}
	return ""
}

// catalogModels loads the profile's models once and caches them.
func (agent *Agent) catalogModels(ctx context.Context) ([]Model, string) {
	agent.catalogOnce.Do(func() {
		dump, ok := agent.profileDump(ctx)
		if !ok {
			return
		}
		var defaults ModelDefaults
		agent.catalog, defaults = ParseModels(dump)
		agent.defaultModel = defaults.Model
		agent.provider = defaults.Provider
	})
	return agent.catalog, agent.defaultModel
}

func (agent *Agent) profileDump(ctx context.Context) (string, bool) {
	catalog, ok := agent.runner.(ProfileCatalog)
	if !ok {
		return "", false
	}
	dump, err := catalog.DumpConfig(ctx)
	if err != nil {
		return "", false
	}
	return dump, true
}

func (agent *Agent) modelConfigOptions(ctx context.Context) []acp.SessionConfigOption {
	return agent.modelConfigOptionsFor(ctx, "")
}

func (agent *Agent) modelConfigOptionsFor(ctx context.Context, selected string) []acp.SessionConfigOption {
	models, current := agent.catalogModels(ctx)
	if len(models) == 0 {
		return nil
	}
	if strings.TrimSpace(selected) != "" {
		current = selected
	}
	options := make([]acp.SessionConfigSelectOption, 0, len(models))
	for _, model := range models {
		name := model.Name
		if name == "" {
			name = model.ID
		}
		options = append(options, acp.SessionConfigSelectOption{
			Name:  name,
			Value: acp.SessionConfigValueId(model.ID),
		})
	}
	category := acp.SessionConfigOptionCategoryModel
	ungrouped := acp.SessionConfigSelectOptionsUngrouped(options)
	return []acp.SessionConfigOption{{
		Select: &acp.SessionConfigOptionSelect{
			Type:         "select",
			Id:           acp.SessionConfigId(modelConfigID),
			Name:         "模型",
			Category:     &category,
			CurrentValue: acp.SessionConfigValueId(current),
			Options: acp.SessionConfigSelectOptions{
				Ungrouped: &ungrouped,
			},
		},
	}}
}

// modelProvider returns the provider that pairs with the profile's model.
func (agent *Agent) modelProvider(ctx context.Context) string {
	agent.catalogModels(ctx)
	agent.mu.Lock()
	defer agent.mu.Unlock()
	return agent.provider
}

func containsModel(models []Model, id string) bool {
	for _, model := range models {
		if model.ID == id {
			return true
		}
	}
	return false
}

func randomID() string {
	buffer := make([]byte, 8)
	if _, err := rand.Read(buffer); err != nil {
		return "session"
	}
	return hex.EncodeToString(buffer)
}
