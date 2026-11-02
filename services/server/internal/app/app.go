package app

import (
	"context"
	"errors"
	"io/fs"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	corepricing "github.com/mediago-dev/mediago-drama/packages/core/pkg/pricing"
	appmcp "github.com/mediago-dev/mediago-drama/services/server/internal/app/mcp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	httphandlers "github.com/mediago-dev/mediago-drama/services/server/internal/http/handlers"
	"github.com/mediago-dev/mediago-drama/services/server/internal/http/middleware"
	httpresponse "github.com/mediago-dev/mediago-drama/services/server/internal/http/response"
	httproutes "github.com/mediago-dev/mediago-drama/services/server/internal/http/routes"
	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/timestamp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
	servicedirectorstage "github.com/mediago-dev/mediago-drama/services/server/internal/service/directorstage"
	servicedocument "github.com/mediago-dev/mediago-drama/services/server/internal/service/document"
	servicegeneration "github.com/mediago-dev/mediago-drama/services/server/internal/service/generation"
	servicetextcompletion "github.com/mediago-dev/mediago-drama/services/server/internal/service/textcompletion"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

var errAgentRuntimeConfigInspectionUnsupported = errors.New("agent runner does not support runtime config inspection")

// UpscaleSettings carries the local upscale microservice configuration into the app.
//
// Address and model defaults live in server.yaml; nodes only persist per-run
// parameters such as scale and dtype.
type UpscaleSettings struct {
	Enabled        bool
	BaseURL        string
	Provider       string
	VideoModel     string
	ImageModel     string
	Dtype          string
	Scale          int
	LocalRange     int
	RequestTimeout time.Duration
	JobTimeout     time.Duration
}

// Config controls local server persistence and runtime behavior.
type Config struct {
	Host           string
	Port           int
	SettingsDBPath string
	MediaDir       string
	WorkspaceDir   string
	ACPCommand     string
	AgentID        string
	AgentBinDir    string
	CodeBuddyPath  string
	DSHCommand     string
	DSHProfile     string
	DSHHome        string
	// DSHProviderSync mirrors the DSH app's providers into the app on startup and
	// before every provider listing. Production turns it on; tests keep it off so
	// they never read the developer's own ~/.dsh.
	DSHProviderSync            bool
	ModelPlatforms             []string
	GenerationCLIs             []string
	MediagoBaseURL             string
	SidecarToken               string
	ProtectedPackImporterPath  string
	AllowUnprotectedPackImport bool
	FFmpegPath                 string
	FFmpegBinDir               string
	JimengBinPath              string
	JimengBinDir               string
	LibTVBinPath               string
	LibTVBinDir                string
	LibTVProjectID             string
	PippitBinPath              string
	PippitBinDir               string
	DocumentMCPConfigPath      string
	AgentBridgeURL             string
	AgentBridgeToken           string
	AgentRunTimeout            time.Duration
	PromptMaxSectionChars      int
	PromptDelivery             string
	Upscale                    UpscaleSettings
	DisableGenerationWorker    bool
	GenerationWorkerInterval   time.Duration
	GenerationWorkerLimit      int
	DisableWorkspaceWatcher    bool
	WorkspaceWatcherInterval   time.Duration
	BillingPrices              corepricing.Table
	RuntimeExtensions          []RuntimeExtension
	agentRunner                agentRunner
	documentOperationRunner    documentOperationRunner
}

// NewHandler returns an HTTP handler for a client-side rendered SPA.
func NewHandler(staticFS fs.FS) http.Handler {
	return NewHandlerWithConfig(staticFS, Config{})
}

// Handler serves HTTP and owns background app resources.
type Handler struct {
	http.Handler
	api *apiHandler
}

// Close stops app workers and flushes buffered resources.
func (handler *Handler) Close() error {
	if handler == nil || handler.api == nil {
		return nil
	}
	return handler.api.Close()
}

// NewHandlerWithConfig returns an HTTP handler with explicit server config.
func NewHandlerWithConfig(staticFS fs.FS, config Config) http.Handler {
	gin.SetMode(gin.ReleaseMode)

	api := newAPIHandler(config)
	if !config.DisableGenerationWorker {
		api.startGenerationWorker(config)
	}
	if !config.DisableWorkspaceWatcher {
		api.startWorkspaceFileWatcher(config)
	}
	// 超分任务由服务端自己推进：前端刷新或关页面时任务也能跑到终态并入库。
	api.startUpscaleWorker()
	mcpHandler := httphandlers.NewMCP(api.agentBridgeToken, func(_ *http.Request) *mcp.Server {
		server, _, err := appmcp.NewExternalServerWithSkillRegistry(api.workspaceState.Dir(), "http", api.events, api.skillRegistry)
		if err != nil {
			slog.Error(
				"external mcp http server unavailable",
				"workspace_dir", api.workspaceState.Dir(),
				"error", err,
			)
			return nil
		}
		return server
	}, func(request *http.Request, projectID string) *mcp.Server {
		config := appmcp.DocumentMCPConfigFromHTTPRequest(request, api)
		server, _, err := appmcp.NewDocumentServerWithSkillRegistry(api.workspaceState.Dir(), projectID, config, "http", api.skillRegistry)
		if err != nil {
			slog.Error(
				"document mcp http server unavailable",
				"project_id", domain.DiagnosticProjectID(projectID),
				"session_id", config.SessionID,
				"run_id", config.RunID,
				"error", err,
			)
			return nil
		}
		return server
	}, func(request *http.Request, projectID string) *mcp.Server {
		query := request.URL.Query()
		server, _, err := appmcp.NewAgentGenerationServer(
			api.workspaceState.Dir(),
			projectID,
			api.generation,
			appmcp.GenerationRunContext{
				SessionID:  query.Get("sessionId"),
				RunID:      query.Get("runId"),
				Selections: api.selection,
			},
			"http",
		)
		if err != nil {
			slog.Error(
				"generation mcp http server unavailable",
				"project_id", domain.DiagnosticProjectID(projectID),
				"error", err,
			)
			return nil
		}
		return server
	})
	router := gin.New()
	router.Use(
		middleware.LocalCORS(),
		middleware.SidecarToken(config.SidecarToken, api.agentBridgeToken),
		middleware.Edition(runtimeEdition(config.RuntimeExtensions)),
		middleware.RequestID(),
		middleware.RequestLogger(),
		middleware.RecoveryLogger(writeError),
	)
	settingsHandler := httphandlers.NewSettings(api.settings)
	runtimeSettingsHandler := httphandlers.NewRuntimeSettings(api.runtimeSettings)
	browserHandler := httphandlers.NewBrowser(api.browserData)
	capabilityHandler := httphandlers.NewCapabilities(api.capability)
	billingHandler := httphandlers.NewBilling(api.billing)
	mediaHandler := httphandlers.NewMediaAssets(api.mediaAssets)
	upscaleHandler := httphandlers.NewUpscale(api.upscale)
	projectAssetHandler := httphandlers.NewProjectAssets(api.projectAssets)
	backendsHandler := httphandlers.NewAgentBackends(api.backendService)
	// 删除项目不该依赖用户先关掉聊天面板：先把该项目的 Agent 运行取消、把一直开着的
	// 会话记录文件关掉，再让目录搬进回收站。Windows 上只要有句柄占着目录就搬不动，
	// 旧行为会直接 409 让用户去关会话。
	if api.workspaceState != nil && api.workspaceState.Documents != nil {
		api.workspaceState.Documents.SetProjectSessionReleaser(func(projectID string) {
			if api.agentRuntime != nil {
				api.agentRuntime.ReleaseProject(projectID)
			}
			if chat := api.workspaceState.Chat; chat != nil {
				if err := chat.CloseProjectAgentSessions(projectID); err != nil {
					slog.Warn(
						"closing project agent sessions failed",
						"project_id", domain.DiagnosticProjectID(projectID),
						"error", err,
					)
				}
			}
		})
	}
	projectHandler := httphandlers.NewProjects(api.workspaceState, randomID)
	projectConfigHandler := httphandlers.NewProjectConfigs(api.workspaceState)
	projectBriefHandler := httphandlers.NewProjectBriefs(api.workspaceState, api.publishProjectBriefUpdated)
	workspaceHandler := httphandlers.NewWorkspace(api.workspaceState, repository.IsRecordNotFound, servicedocument.IsWorkspaceVersionConflict, api.projectAssets)
	episodePreviewHandler := httphandlers.NewEpisodePreview(api.workspaceState, api.mediaAssets, api.previewStreamer)
	episodeExportHandler := httphandlers.NewEpisodeExport(api.episodeExport)
	jianyingDraftHandler := httphandlers.NewJianyingDraft(api.jianyingDraft)
	workspaceEventHandler := httphandlers.NewWorkspaceEvents(api)
	promptPackHandler := httphandlers.NewPromptPacks(api.promptPack)
	promptTemplateHandler := httphandlers.NewPromptTemplates(api.promptTemplates)
	promptLibraryHandler := httphandlers.NewPromptLibrary(api.promptLibrary)
	skillHandler := httphandlers.NewSkills(api.skillRegistry)
	codexSkillHandler := httphandlers.NewCodexSkills(api.codexSkills)
	approvalHandler := httphandlers.NewDocumentToolApprovals(api.workspaceState, repository.IsRecordNotFound)
	selectionHandler := httphandlers.NewAgentSelections(api.selection, repository.IsRecordNotFound)
	attentionHandler := httphandlers.NewAgentAttention(api.attention)
	permissionHandler := httphandlers.NewAgentPermissions(api)
	chatHandler := httphandlers.NewAgentChat(api.workspaceState, api.PendingAgentPermissions)
	messageHandler := httphandlers.NewAgentMessages(api)
	documentOperationsHandler := httphandlers.NewDocumentOperations(api)
	generationTaskHandler := httphandlers.NewGenerationTasks(api.generation)
	generationTextHandler := httphandlers.NewGenerationText(api.generation)
	generationPreferenceHandler := httphandlers.NewGenerationPreferences(api.generation)
	generationPresetHandler := httphandlers.NewGenerationPresets(api.generationPresets)
	directorStageHandler := httphandlers.NewDirectorStage(servicedirectorstage.NewService(
		func(ctx context.Context, request servicedirectorstage.CompletionRequest) (string, error) {
			executor := servicetextcompletion.ExecutorType(strings.TrimSpace(request.Executor))
			if executor == "" {
				executor = servicetextcompletion.ExecutorAuto
			}
			return api.generation.CompleteText(ctx, servicegeneration.TextCompletionRequest{
				Prompt:            request.Prompt,
				SystemInstruction: request.SystemInstruction,
				Executor:          executor,
				RouteID:           request.RouteID,
				Model:             request.Model,
			})
		},
	))
	workflowHandler := httphandlers.NewWorkflows(api.workflows)
	workflowExecutionHandler := httphandlers.NewWorkflowExecutionHandler(api.workflowExecution)
	internalEventHandler := httphandlers.NewInternalEvents(api.agentBridgeToken, api)
	agentEventHandler := httphandlers.NewAgentEvents(api)
	runtimeHandler := httphandlers.NewAgentRuntime(newAgentRuntimeConfigInspector(api))
	sessionHandler := httphandlers.NewAgentSessions(api.agentSessions, randomID, func(status agentSessionStatus) {
		if api.selection != nil && strings.TrimSpace(status.RunID) != "" {
			count, err := api.selection.CancelPendingByRun(status.ProjectID, status.RunID)
			if err != nil {
				slog.Warn(
					"cancelling pending selections with agent run failed",
					"session_id", status.SessionID,
					"run_id", status.RunID,
					"project_id", status.ProjectID,
					"error", err,
				)
			} else if count > 0 {
				slog.Info(
					"cancelled pending selections with agent run",
					"session_id", status.SessionID,
					"run_id", status.RunID,
					"project_id", status.ProjectID,
					"selection_count", count,
				)
			}
		}
		api.events.Publish(agentEvent{
			ID:        mustRandomID("event"),
			SessionID: status.SessionID,
			ProjectID: status.ProjectID,
			RunID:     status.RunID,
			Type:      "agent.run.cancelled",
			Message:   "Agent 运行已中断。",
			CreatedAt: timestamp.NowRFC3339Nano(),
		})
	}, api.AgentSessionStatus)

	healthHandler := httphandlers.NewHealth(api.ReadinessError)

	httproutes.Register(router, httproutes.Handlers{
		Health:                healthHandler,
		MCP:                   mcpHandler,
		Settings:              settingsHandler,
		RuntimeSettings:       runtimeSettingsHandler,
		Capabilities:          capabilityHandler,
		Billing:               billingHandler,
		Storage:               httphandlers.NewStorage(api.workspaceState),
		MediaAssets:           mediaHandler,
		Upscale:               upscaleHandler,
		Browser:               browserHandler,
		ProjectAssets:         projectAssetHandler,
		AgentBackends:         backendsHandler,
		Projects:              projectHandler,
		ProjectDirectories:    httphandlers.NewProjectDirectories(api.workspaceState),
		ProjectTransfers:      httphandlers.NewProjectTransfers(api.workspaceState),
		ProjectConfigs:        projectConfigHandler,
		ProjectBriefs:         projectBriefHandler,
		Workspace:             workspaceHandler,
		EpisodePreview:        episodePreviewHandler,
		EpisodeExport:         episodeExportHandler,
		JianyingDraft:         jianyingDraftHandler,
		WorkspaceEvents:       workspaceEventHandler,
		PromptPacks:           promptPackHandler,
		PromptTemplates:       promptTemplateHandler,
		PromptLibrary:         promptLibraryHandler,
		Skills:                skillHandler,
		CodexSkills:           codexSkillHandler,
		DocumentToolApprovals: approvalHandler,
		AgentSelections:       selectionHandler,
		AgentAttention:        attentionHandler,
		AgentPermissions:      permissionHandler,
		AgentChat:             chatHandler,
		AgentMessages:         messageHandler,
		DocumentOperations:    documentOperationsHandler,
		GenerationTasks:       generationTaskHandler,
		GenerationText:        generationTextHandler,
		GenerationPreferences: generationPreferenceHandler,
		GenerationPresets:     generationPresetHandler,
		DirectorStage:         directorStageHandler,
		Workflows:             workflowHandler,
		WorkflowExecution:     workflowExecutionHandler,
		WorkflowRun:           httphandlers.NewWorkflowRunHandler(api.workflowRuns),
		InternalEvents:        internalEventHandler,
		AgentEvents:           agentEventHandler,
		AgentRuntime:          runtimeHandler,
		AgentSessions:         sessionHandler,
	})
	for _, extension := range api.runtimeExtensions {
		if extension == nil {
			continue
		}
		extension.RegisterRoutes(router, RuntimeExtensionServices{
			PromptPacks:  api.promptPack,
			WorkspaceDir: api.workspaceState.Dir(),
		})
	}
	registerDevelopmentDocs(router)

	static := httphandlers.NewSPA(staticFS)
	router.NoRoute(func(context *gin.Context) {
		if strings.HasPrefix(context.Request.URL.Path, "/api/") {
			writeError(context, http.StatusNotFound, "api route not found")
			return
		}

		static.Serve(context)
	})

	return &Handler{Handler: router, api: api}
}

func newAgentRuntimeConfigInspector(api *apiHandler) httphandlers.AgentRuntimeConfigInspector {
	return func(ctx context.Context, projectID string) (agentRuntimeConfigResponse, error) {
		if api == nil {
			return agentRuntimeConfigResponse{}, errAgentRuntimeConfigInspectionUnsupported
		}
		inspector, ok := api.agentRunner.(agentRuntimeConfigInspector)
		if !ok {
			return agentRuntimeConfigResponse{}, errAgentRuntimeConfigInspectionUnsupported
		}
		projectDir, err := api.workspaceState.StateService().Documents.ProjectDir(projectID)
		if err != nil {
			return agentRuntimeConfigResponse{}, err
		}
		return inspector.InspectSessionConfig(ctx, projectID, projectDir)
	}
}

func writeError(context *gin.Context, status int, message string) {
	httpresponse.Error(context, status, message)
}
