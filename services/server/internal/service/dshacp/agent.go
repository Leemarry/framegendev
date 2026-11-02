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

	catalogOnce sync.Once
	catalog     Catalog
	catalogErr  error
	selection   Selection
	// available reports whether a route's credential resolves. It is shared
	// with the self-check so the picker and the run cannot disagree about
	// which relays are usable.
	available ProviderAvailability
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
	// effort is the reasoning level for this session, empty when the selected
	// model declares none or the user has not picked one.
	effort string
	cancel context.CancelFunc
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
	agent.loadCatalog(ctx)
	if agent.catalogErr != nil {
		return acp.NewSessionResponse{}, agent.catalogErr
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

	route, model := agent.routeFor(ctx, state.selectedModel())

	runCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	state.setCancel(cancel)
	defer state.clearCancel(cancel)

	outcome, err := agent.runner.Run(runCtx, RunRequest{
		Cwd:           state.cwd,
		Task:          task,
		SessionID:     state.sessionID(),
		Model:         model,
		ModelProvider: route,
		Reasoning:     state.selectedEffort(),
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

// SetSessionConfigOption applies a model or reasoning-level choice for the
// session. DSH has no per-run flag for either, so the choices are stored here
// and turned into a --patch overlay on the next turn.
func (agent *Agent) SetSessionConfigOption(ctx context.Context, params acp.SetSessionConfigOptionRequest) (acp.SetSessionConfigOptionResponse, error) {
	if params.ValueId == nil {
		return acp.SetSessionConfigOptionResponse{}, nil
	}
	request := *params.ValueId
	if string(request.ConfigId) == effortConfigID {
		return agent.setSessionEffort(ctx, request)
	}
	if string(request.ConfigId) != modelConfigID {
		return acp.SetSessionConfigOptionResponse{}, nil
	}
	state, ok := agent.session(request.SessionId)
	if !ok {
		return acp.SetSessionConfigOptionResponse{}, fmt.Errorf("unknown session %s", request.SessionId)
	}
	value := strings.TrimSpace(string(request.Value))
	if value == "" {
		return acp.SetSessionConfigOptionResponse{}, fmt.Errorf("model value is required")
	}
	catalog := agent.loadCatalog(ctx)
	if choice, model, ok := catalog.ChoiceForPickerValue(value, agent.available); ok {
		if !choice.Available {
			return acp.SetSessionConfigOptionResponse{}, fmt.Errorf(
				"provider %q has no usable credential; missing %s", choice.Route, providerKeyName(catalog, choice.Route))
		}
		value = PickerValue(choice.Route, model)
	} else if len(catalog.Providers) > 0 {
		// The picker only ever emits values a route declares, so anything else
		// is a client bug rather than a model DSH might accept.
		return acp.SetSessionConfigOptionResponse{}, fmt.Errorf("unknown model %q", value)
	}
	// Reasoning levels are per-model, so a model switch invalidates the level
	// the session was holding.
	if value != state.selectedModel() {
		state.setSelectedEffort("")
	}
	state.setSelectedModel(value)
	return acp.SetSessionConfigOptionResponse{
		ConfigOptions: agent.modelConfigOptionsWithEffort(ctx, value, state.selectedEffort()),
	}, nil
}

// setSessionEffort applies a reasoning-level choice for the session.
func (agent *Agent) setSessionEffort(ctx context.Context, request acp.SetSessionConfigOptionValueId) (acp.SetSessionConfigOptionResponse, error) {
	state, ok := agent.session(request.SessionId)
	if !ok {
		return acp.SetSessionConfigOptionResponse{}, fmt.Errorf("unknown session %s", request.SessionId)
	}
	level := strings.TrimSpace(string(request.Value))
	if level == "" {
		return acp.SetSessionConfigOptionResponse{}, fmt.Errorf("reasoning level is required")
	}
	// Until the user picks a model explicitly the session runs the profile
	// default, so the level applies to that model rather than erroring out.
	pickerValue := state.selectedModel()
	if pickerValue == "" {
		selection := agent.loadSelection(ctx)
		pickerValue = PickerValue(selection.Route, selection.Model)
	}
	choice, model, ok := agent.loadCatalog(ctx).ChoiceForPickerValue(pickerValue, agent.available)
	if !ok {
		return acp.SetSessionConfigOptionResponse{}, fmt.Errorf("select a model before choosing a reasoning level")
	}
	declared, ok := modelByID(choice.Models, model)
	if !ok {
		return acp.SetSessionConfigOptionResponse{}, fmt.Errorf("unknown model %q", model)
	}
	// Reject levels this model does not declare: the profile's own list is the
	// only authority on what the relay accepts.
	if !containsString(declared.Efforts, level) {
		return acp.SetSessionConfigOptionResponse{}, fmt.Errorf(
			"model %q does not accept reasoning level %q", model, level)
	}
	state.setSelectedEffort(level)
	return acp.SetSessionConfigOptionResponse{
		ConfigOptions: agent.modelConfigOptionsWithEffort(ctx, state.selectedModel(), level),
	}, nil
}

// providerKeyName names the environment variable a route needs, for error text.
func providerKeyName(catalog Catalog, route string) string {
	provider, ok := catalog.provider(route)
	if !ok || strings.TrimSpace(provider.APIKeyEnv) == "" {
		return "credential"
	}
	return provider.APIKeyEnv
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

func (state *sessionState) selectedEffort() string {
	state.mu.Lock()
	defer state.mu.Unlock()
	return state.effort
}

func (state *sessionState) setSelectedEffort(effort string) {
	state.mu.Lock()
	state.effort = effort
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

// loadSelection resolves the route and model catalog once and caches it.
//
// Both the model picker and the runs come from this one call: the model list is
// route-specific (a profile can list a model under one relay and reject it under
// another), so advertising models from a route the turn will not use is how the
// picker ends up offering values DSH refuses.
func (agent *Agent) loadSelection(ctx context.Context) Selection {
	agent.loadCatalog(ctx)
	return agent.selection
}

// loadCatalog reads the profile dump once and caches both the catalog and the
// route a default turn would use.
//
// The picker and the runs both read this, so they cannot advertise and run
// different things.
func (agent *Agent) loadCatalog(ctx context.Context) Catalog {
	agent.catalogOnce.Do(func() {
		agent.available = credentialAvailable(agent.runner)
		agent.catalog, agent.selection, agent.catalogErr = resolveCatalog(ctx, agent.runner, agent.available)
	})
	return agent.catalog
}

// resolveCatalog reads the profile dump and picks the route to run.
func resolveCatalog(ctx context.Context, runner CommandRunner, available ProviderAvailability) (Catalog, Selection, error) {
	catalogSource, ok := runner.(ProfileCatalog)
	if !ok {
		return Catalog{}, Selection{}, nil
	}
	dump, err := catalogSource.DumpConfig(ctx)
	if err != nil {
		return Catalog{}, Selection{}, fmt.Errorf("读取 DeepSeek 模型配置失败: %w", err)
	}
	catalog := ParseCatalog(dump)
	selection, _ := SelectProvider(catalog, available)
	return catalog, selection, nil
}

// credentialAvailable reports whether one apiKeyEnv can actually be resolved by
// the adapter, using the same rules as the run path: the process environment
// first, then the DSH credential store.
func credentialAvailable(runner CommandRunner) ProviderAvailability {
	home := ""
	if cliRunner, ok := runner.(*CLIRunner); ok {
		home = cliRunner.Home
	}
	return credentialResolver(home)
}

// routeFor returns the route and model one turn should run with.
//
// An empty pair means "run the profile default untouched": the overlay is only
// written when the turn actually needs something other than what the profile
// already defaults to. A picker value carries its own route, so the turn runs
// against the relay the user actually picked instead of guessing from the model
// id — the same id can be declared by several routes, and DSH rejects it on a
// route that does not declare it.
func (agent *Agent) routeFor(ctx context.Context, selected string) (string, string) {
	catalog := agent.loadCatalog(ctx)
	selection := agent.selection
	value := strings.TrimSpace(selected)
	route, model := selection.Route, selection.Model
	switch {
	case value == "":
		// Keep the resolved default turn.
	case strings.Contains(value, providerSeparator):
		if choice, picked, ok := catalog.ChoiceForPickerValue(value, agent.available); ok {
			route, model = choice.Route, picked
			break
		}
		// An unparseable value must not silently run something else.
		route, model = "", value
	default:
		model = value
		if route == "" {
			break
		}
		if provider, ok := catalog.providerForModel(model); ok {
			route = provider.Route
		}
	}
	if route == strings.TrimSpace(catalog.DefaultProvider) && model == strings.TrimSpace(catalog.DefaultModel) {
		return "", ""
	}
	return route, model
}

func (agent *Agent) modelConfigOptions(ctx context.Context) []acp.SessionConfigOption {
	return agent.modelConfigOptionsFor(ctx, "")
}

// modelConfigOptionsFor builds the model picker: one group per provider, each
// holding that provider's own models.
//
// The picker deliberately lists every provider, not just the route this turn
// would use. A list scoped to one route cannot answer "how many relays do I have
// and which one broke", and it leaves the user unable to switch away from a dead
// relay without editing the profile. Routes whose credential does not resolve
// are still listed, described as unavailable, so the gap is visible.
func (agent *Agent) modelConfigOptionsFor(ctx context.Context, selected string) []acp.SessionConfigOption {
	return agent.modelConfigOptionsWithEffort(ctx, selected, "")
}

// modelConfigOptionsWithEffort builds both controls, carrying the session's
// chosen reasoning level so a re-render does not silently drop it.
func (agent *Agent) modelConfigOptionsWithEffort(ctx context.Context, selected, effort string) []acp.SessionConfigOption {
	catalog := agent.loadCatalog(ctx)
	choices := catalog.Choices(agent.available)
	if len(choices) == 0 {
		return nil
	}
	current := strings.TrimSpace(selected)
	if current == "" {
		selection := agent.loadSelection(ctx)
		current = PickerValue(selection.Route, selection.Model)
	}

	groups := make([]acp.SessionConfigSelectGroup, 0, len(choices))
	for _, choice := range choices {
		options := make([]acp.SessionConfigSelectOption, 0, len(choice.Models))
		for _, model := range choice.Models {
			name := model.Name
			if name == "" {
				name = model.ID
			}
			option := acp.SessionConfigSelectOption{
				Name:  name,
				Value: acp.SessionConfigValueId(PickerValue(choice.Route, model.ID)),
			}
			if !choice.Available {
				reason := "不可用：缺少凭据"
				option.Description = &reason
			}
			options = append(options, option)
		}
		if len(options) == 0 {
			continue
		}
		groups = append(groups, acp.SessionConfigSelectGroup{
			Group:   acp.SessionConfigGroupId(choice.Route),
			Name:    choice.Label(),
			Options: options,
		})
	}
	if len(groups) == 0 {
		return nil
	}

	category := acp.SessionConfigOptionCategoryModel
	grouped := acp.SessionConfigSelectOptionsGrouped(groups)
	options := []acp.SessionConfigOption{{
		Select: &acp.SessionConfigOptionSelect{
			Type:         "select",
			Id:           acp.SessionConfigId(modelConfigID),
			Name:         "模型",
			Category:     &category,
			CurrentValue: acp.SessionConfigValueId(current),
			Options: acp.SessionConfigSelectOptions{
				Grouped: &grouped,
			},
		},
	}}
	if option := agent.effortOptionFor(ctx, current, effort); option != nil {
		options = append(options, *option)
	}
	return options
}

// effortOptionFor builds the reasoning-level control for the selected model.
//
// The shown value is the session's own choice when there is one, otherwise the
// profile's default level — showing the first declared level instead would
// claim the turn runs "off" while the profile actually runs "high".
func (agent *Agent) effortOptionFor(ctx context.Context, pickerValue, chosen string) *acp.SessionConfigOption {
	catalog := agent.loadCatalog(ctx)
	choice, model, ok := catalog.ChoiceForPickerValue(pickerValue, agent.available)
	if !ok {
		return nil
	}
	declared, ok := modelByID(choice.Models, model)
	if !ok {
		return nil
	}
	selected := strings.TrimSpace(chosen)
	if selected == "" && choice.Route == catalog.DefaultProvider && model == catalog.DefaultModel {
		selected = catalog.DefaultReasoning
	}
	return effortConfigOption(declared, selected)
}

// effortConfigID is the ACP config option id used for the reasoning level.
const effortConfigID = "reasoning"

// effortConfigOption builds the reasoning-level picker for one model.
//
// The levels come from the selected model's own `reasoningEfforts:` block, not
// from a global list: relays declare different sets (one adds xhigh, another
// stops at max), so a shared list would offer levels the model rejects. A model
// that declares none gets no control at all, which is the honest answer.
func effortConfigOption(model Model, selected string) *acp.SessionConfigOption {
	levels := model.Efforts
	if len(levels) == 0 {
		return nil
	}
	options := make([]acp.SessionConfigSelectOption, 0, len(levels))
	for _, level := range levels {
		options = append(options, acp.SessionConfigSelectOption{
			Name:  effortLabel(level),
			Value: acp.SessionConfigValueId(level),
		})
	}
	current := strings.TrimSpace(selected)
	if !containsString(levels, current) {
		current = levels[0]
	}
	category := acp.SessionConfigOptionCategoryThoughtLevel
	ungrouped := acp.SessionConfigSelectOptionsUngrouped(options)
	return &acp.SessionConfigOption{
		Select: &acp.SessionConfigOptionSelect{
			Type:         "select",
			Id:           acp.SessionConfigId(effortConfigID),
			Name:         "推理强度",
			Category:     &category,
			CurrentValue: acp.SessionConfigValueId(current),
			Options: acp.SessionConfigSelectOptions{
				Ungrouped: &ungrouped,
			},
		},
	}
}

// effortLabel renders one level for display, keeping the profile's own spelling
// for anything unusual rather than inventing a translation.
func effortLabel(level string) string {
	switch strings.ToLower(strings.TrimSpace(level)) {
	case "off":
		return "Off"
	case "low":
		return "Low"
	case "medium":
		return "Medium"
	case "high":
		return "High"
	case "xhigh":
		return "Extra High"
	case "max":
		return "Max"
	default:
		return level
	}
}

// containsString reports whether values holds want, ignoring case.
func containsString(values []string, want string) bool {
	want = strings.ToLower(strings.TrimSpace(want))
	if want == "" {
		return false
	}
	for _, value := range values {
		if strings.ToLower(strings.TrimSpace(value)) == want {
			return true
		}
	}
	return false
}

// modelByID finds one model in a provider's own list.
func modelByID(models []Model, id string) (Model, bool) {
	for _, model := range models {
		if model.ID == id {
			return model, true
		}
	}
	return Model{}, false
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
