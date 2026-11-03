package routes

import (
	"github.com/gin-gonic/gin"
	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
	httphandlers "github.com/mediago-dev/mediago-drama/services/server/internal/http/handlers"
	serviceevents "github.com/mediago-dev/mediago-drama/services/server/internal/service/events"
)

// Handlers groups the concrete HTTP handlers used by the app router.
type Handlers struct {
	Health                httphandlers.Health
	MCP                   httphandlers.MCP
	Settings              httphandlers.Settings
	Capabilities          httphandlers.Capabilities
	Billing               httphandlers.Billing
	Storage               httphandlers.Storage
	MediaAssets           httphandlers.MediaAssets
	Upscale               httphandlers.Upscale
	Browser               httphandlers.Browser
	ProjectAssets         httphandlers.ProjectAssets
	AgentBackends         httphandlers.AgentBackends
	Projects              httphandlers.Projects
	ProjectDirectories    httphandlers.ProjectDirectories
	ProjectTransfers      httphandlers.ProjectTransfers
	ProjectConfigs        httphandlers.ProjectConfigs
	ProjectBriefs         httphandlers.ProjectBriefs
	Workspace             httphandlers.Workspace
	EpisodePreview        httphandlers.EpisodePreview
	EpisodeExport         httphandlers.EpisodeExport
	JianyingDraft         httphandlers.JianyingDraft
	WorkspaceEvents       httphandlers.WorkspaceEvents
	PromptPacks           httphandlers.PromptPacks
	PromptTemplates       httphandlers.PromptTemplates
	PromptLibrary         httphandlers.PromptLibrary
	Skills                httphandlers.Skills
	CodexSkills           httphandlers.CodexSkills
	DocumentToolApprovals httphandlers.DocumentToolApprovals
	AgentSelections       httphandlers.AgentSelections
	AgentAttention        httphandlers.AgentAttention
	AgentPermissions      httphandlers.AgentPermissions
	AgentChat             httphandlers.AgentChat
	AgentMessages         httphandlers.AgentMessages
	DocumentOperations    httphandlers.DocumentOperations
	GenerationTasks       httphandlers.GenerationTasks
	GenerationText        httphandlers.GenerationText
	GenerationPreferences httphandlers.GenerationPreferences
	GenerationPresets     httphandlers.GenerationPresets
	DirectorStage         httphandlers.DirectorStage
	Workflows             httphandlers.Workflows
	WorkflowExecution     *httphandlers.WorkflowExecutionHandler
	WorkflowRun           *httphandlers.WorkflowRunHandler
	RuntimeSettings       httphandlers.RuntimeSettings
	InternalEvents        httphandlers.InternalEvents
	AgentEvents           httphandlers.AgentEvents
	AgentRuntime          httphandlers.AgentRuntime
	AgentSessions         httphandlers.AgentSessions
}

// Register attaches all app routes to the provided Gin engine.
func Register(router *gin.Engine, handlers Handlers) {
	router.Any("/mcp", handlers.MCP.HandleExternalMCP)
	router.Any(mediamcp.LegacyDocumentHTTPPath, handlers.MCP.HandleLegacyDocumentMCP)
	router.Any(mediamcp.LegacyGenerationHTTPPath, handlers.MCP.HandleLegacyGenerationMCP)

	apiRoutes := router.Group("/api/v1")
	registerCoreRoutes(apiRoutes, handlers)
	registerSettingsRoutes(apiRoutes, handlers)
	registerGenerationRoutes(apiRoutes, handlers)
	registerWorkflowRoutes(apiRoutes, handlers)
	registerAgentRoutes(apiRoutes, handlers)
	registerProjectRoutes(apiRoutes.Group("/projects/:projectId"), handlers)
}

func registerCoreRoutes(apiRoutes *gin.RouterGroup, handlers Handlers) {
	apiRoutes.GET("/health", handlers.Health.HandleHealth)
	apiRoutes.GET("/capabilities", handlers.Capabilities.HandleListCapabilities)
	apiRoutes.GET("/upscale/health", handlers.Upscale.HandleUpscaleHealth)
	apiRoutes.GET("/billing/summary", handlers.Billing.HandleBillingSummary)
	apiRoutes.GET("/projects", handlers.Projects.HandleListProjects)
	apiRoutes.GET("/storage/statistics", handlers.Storage.HandleStatistics)
	apiRoutes.POST("/storage/poster-cache/preview", handlers.Storage.HandlePosterPreview)
	apiRoutes.POST("/storage/poster-cache/cleanup", handlers.Storage.HandlePosterCleanup)
	apiRoutes.POST("/projects", handlers.Projects.HandleCreateProject)
	apiRoutes.POST("/projects/open/preview", handlers.ProjectDirectories.HandlePreview)
	apiRoutes.POST("/projects/open", handlers.ProjectDirectories.HandleOpen)
	apiRoutes.POST("/projects/packages/preview", handlers.ProjectTransfers.HandlePreview)
	apiRoutes.POST("/projects/packages/import", handlers.ProjectTransfers.HandleImport)
	apiRoutes.GET("/packs", handlers.PromptPacks.HandleListPacks)
	apiRoutes.POST("/packs", handlers.PromptPacks.HandleCreatePack)
	apiRoutes.POST("/packs/import", handlers.PromptPacks.HandleImportPack)
	apiRoutes.POST("/packs/install", handlers.PromptPacks.HandleInstallPack)
	apiRoutes.POST("/packs/:id/fork", handlers.PromptPacks.HandleForkPack)
	apiRoutes.GET("/packs/:id/contents", handlers.PromptPacks.HandleGetPackContents)
	apiRoutes.PUT("/packs/:id/contents", handlers.PromptPacks.HandlePutPackContents)
	apiRoutes.POST("/packs/:id/categories", handlers.PromptPacks.HandleCreatePackCategory)
	apiRoutes.PUT("/packs/:id/categories/:categoryId", handlers.PromptPacks.HandleUpdatePackCategory)
	apiRoutes.DELETE("/packs/:id/categories/:categoryId", handlers.PromptPacks.HandleDeletePackCategory)
	apiRoutes.POST("/packs/:id/entries/copy", handlers.PromptPacks.HandleCopyPackEntries)
	apiRoutes.POST("/packs/:id/entries", handlers.PromptPacks.HandleCreatePackEntry)
	apiRoutes.PUT("/packs/:id/entries", handlers.PromptPacks.HandlePutPackEntry)
	apiRoutes.POST("/packs/:id/entries/reset", handlers.PromptPacks.HandleResetPackEntry)
	apiRoutes.POST("/packs/:id/entries/detach", handlers.PromptPacks.HandleDetachPackEntry)
	apiRoutes.POST("/packs/:id/entries/remove", handlers.PromptPacks.HandleRemovePackEntry)
	apiRoutes.PUT("/packs/:id/skills/:slug/enabled", handlers.PromptPacks.HandleSetBuiltinSkillEnabled)
	apiRoutes.GET("/packs/:id/export", handlers.PromptPacks.HandleExportPack)
	apiRoutes.POST("/packs/:id/reset", handlers.PromptPacks.HandleResetPack)
	apiRoutes.PATCH("/packs/:id", handlers.PromptPacks.HandlePatchPack)
	apiRoutes.DELETE("/packs/:id", handlers.PromptPacks.HandleDeletePack)
	apiRoutes.GET("/prompt-templates", handlers.PromptTemplates.HandleListPromptTemplates)
	apiRoutes.PUT("/prompt-templates/:id", handlers.PromptTemplates.HandlePutPromptTemplate)
	apiRoutes.POST("/prompt-templates/:id/reset", handlers.PromptTemplates.HandleResetPromptTemplate)
	apiRoutes.GET("/prompt-templates/:id/versions", handlers.PromptTemplates.HandleListPromptTemplateVersions)
	apiRoutes.POST("/prompt-templates/:id/versions", handlers.PromptTemplates.HandlePostPromptTemplateVersion)
	apiRoutes.POST(
		"/prompt-templates/:id/versions/:versionId/apply",
		handlers.PromptTemplates.HandleApplyPromptTemplateVersion,
	)
	apiRoutes.DELETE(
		"/prompt-templates/:id/versions/:versionId",
		handlers.PromptTemplates.HandleDeletePromptTemplateVersion,
	)
	apiRoutes.GET("/prompt-categories", handlers.PromptLibrary.HandleListCategories)
	apiRoutes.POST("/prompt-categories", handlers.PromptLibrary.HandlePostCategory)
	apiRoutes.GET("/prompt-presets", handlers.PromptLibrary.HandleListPrompts)
	apiRoutes.POST("/prompt-presets", handlers.PromptLibrary.HandlePostPrompt)
	apiRoutes.GET("/prompt-presets/:id", handlers.PromptLibrary.HandleGetPrompt)
	apiRoutes.GET("/prompt-presets/:id/use", handlers.PromptLibrary.HandleGetPromptForUse)
	apiRoutes.PUT("/prompt-presets/:id", handlers.PromptLibrary.HandlePutPrompt)
	apiRoutes.POST("/prompt-presets/:id/reset", handlers.PromptLibrary.HandleResetPrompt)
	apiRoutes.DELETE("/prompt-presets/:id", handlers.PromptLibrary.HandleDeletePrompt)
	apiRoutes.GET("/skills", handlers.Skills.HandleListSkills)
	apiRoutes.POST("/skills", handlers.Skills.HandlePostSkill)
	apiRoutes.POST("/skills/import", handlers.Skills.HandleImportSkills)
	apiRoutes.GET("/skills/:name", handlers.Skills.HandleGetSkill)
	apiRoutes.PUT("/skills/:name", handlers.Skills.HandlePutSkill)
	apiRoutes.POST("/skills/:name/reset", handlers.Skills.HandleResetSkill)
	apiRoutes.DELETE("/skills/:name", handlers.Skills.HandleDeleteSkill)
	apiRoutes.GET("/codex-skills", handlers.CodexSkills.HandleListCodexSkills)
	apiRoutes.GET("/codex-skills/:id", handlers.CodexSkills.HandleGetCodexSkill)
	apiRoutes.GET("/agent/backends", handlers.AgentBackends.HandleListBackends)
	apiRoutes.GET("/agent/backends/:id/health", handlers.AgentBackends.HandleBackendHealth)
	apiRoutes.GET("/agent/backends/:id/path", handlers.AgentBackends.HandleBackendPath)
	apiRoutes.POST("/agent/backends/:id/browse-directory", handlers.AgentBackends.HandleBrowseBackendDirectory)
	apiRoutes.PUT("/agent/backends/:id/path", handlers.AgentBackends.HandleSaveBackendPath)
	apiRoutes.POST("/agent/backends/active", handlers.AgentBackends.HandleSelectBackend)
	apiRoutes.GET("/media-assets", handlers.MediaAssets.HandleMediaAssets)
	apiRoutes.GET("/asset-catalog/assets", handlers.MediaAssets.HandleAssetCatalogAssets)
	apiRoutes.GET("/asset-catalog/facets", handlers.MediaAssets.HandleAssetCatalogFacets)
	apiRoutes.GET("/asset-catalog/assets/:assetId", handlers.MediaAssets.HandleGetAssetCatalogAsset)
	apiRoutes.GET("/asset-catalog/assets/:assetId/analysis", handlers.MediaAssets.HandleGetAssetCatalogAnalysis)
	apiRoutes.PATCH("/asset-catalog/assets/:assetId", handlers.MediaAssets.HandlePatchAssetCatalogAsset)
	apiRoutes.DELETE("/asset-catalog/assets/:assetId", handlers.MediaAssets.HandleDeleteAssetCatalogAsset)
	apiRoutes.POST("/asset-catalog/assets/:assetId/restore", handlers.MediaAssets.HandleRestoreAssetCatalogAsset)
	apiRoutes.POST("/asset-catalog/assets/:assetId/copy-to-project", handlers.MediaAssets.HandleCopyAssetCatalogAsset)
	apiRoutes.GET("/asset-library-folders", handlers.MediaAssets.HandleLibraryFolders)
	apiRoutes.GET("/asset-library-folders/layout", handlers.MediaAssets.HandleLibraryFolderLayout)
	apiRoutes.POST("/asset-library-folders", handlers.MediaAssets.HandleCreateLibraryFolder)
	apiRoutes.PUT("/asset-library-folders/:folderId", handlers.MediaAssets.HandleRenameLibraryFolder)
	apiRoutes.DELETE("/asset-library-folders/:folderId", handlers.MediaAssets.HandleDeleteLibraryFolder)
	apiRoutes.PATCH("/asset-library-folders/:folderId", handlers.MediaAssets.HandleReparentLibraryFolder)
	apiRoutes.POST("/media-assets", handlers.MediaAssets.HandleUploadMediaAsset)
	apiRoutes.POST("/media-assets/scan", handlers.MediaAssets.HandleScanMediaAssets)
	apiRoutes.GET("/media-assets/:assetId/content", handlers.MediaAssets.HandleMediaAssetContent)
	apiRoutes.GET("/media-assets/:assetId/poster", handlers.MediaAssets.HandleMediaAssetPoster)
	apiRoutes.PUT("/media-assets/:assetId", handlers.MediaAssets.HandleUpdateMediaAsset)
	apiRoutes.DELETE("/media-assets/:assetId", handlers.MediaAssets.HandleDeleteMediaAsset)
	apiRoutes.POST("/media-assets/:assetId/trash", handlers.MediaAssets.HandleTrashMediaAsset)
	apiRoutes.POST("/media-assets/:assetId/restore", handlers.MediaAssets.HandleRestoreMediaAsset)
	apiRoutes.GET("/media-assets/:assetId/references", handlers.MediaAssets.HandleMediaAssetReferences)
	apiRoutes.POST("/asset-catalog/use", handlers.MediaAssets.HandleAssetCatalogUse)
	apiRoutes.GET("/browser-bookmarks", handlers.Browser.HandleListBrowserBookmarks)
	apiRoutes.POST("/browser-bookmarks", handlers.Browser.HandleCreateBrowserBookmark)
	apiRoutes.PUT("/browser-bookmarks/order", handlers.Browser.HandleReorderBrowserBookmarks)
	apiRoutes.PATCH("/browser-bookmarks/:id", handlers.Browser.HandleUpdateBrowserBookmark)
	apiRoutes.DELETE("/browser-bookmarks/:id", handlers.Browser.HandleDeleteBrowserBookmark)
	apiRoutes.GET("/browser-downloads", handlers.Browser.HandleListBrowserDownloads)
	apiRoutes.POST("/browser-downloads", handlers.Browser.HandleCreateBrowserDownload)
	apiRoutes.PUT("/browser-downloads/:id", handlers.Browser.HandleUpdateBrowserDownloadTarget)
	apiRoutes.POST("/browser-downloads/:id/import", handlers.Browser.HandleImportBrowserDownload)
	apiRoutes.DELETE("/browser-downloads/:id", handlers.Browser.HandleDeleteBrowserDownload)
	apiRoutes.Any("/internal/agent/document-mcp", handlers.MCP.HandleInternalDocumentMCP)
	apiRoutes.Any("/internal/agent/generation-mcp", handlers.MCP.HandleInternalGenerationMCP)
	apiRoutes.Any(
		"/internal/projects/:projectId/agent/document-mcp",
		handlers.MCP.HandleProjectDocumentMCP,
	)
	apiRoutes.Any(
		"/internal/projects/:projectId/agent/generation-mcp",
		handlers.MCP.HandleProjectGenerationMCP,
	)
	apiRoutes.POST(
		serviceevents.InternalEventsPublishRoute,
		handlers.InternalEvents.HandleInternalPublishEvent,
	)
}

func registerSettingsRoutes(apiRoutes *gin.RouterGroup, handlers Handlers) {
	apiRoutes.GET("/settings/browser", handlers.Browser.HandleGetBrowserSettings)
	apiRoutes.PUT("/settings/browser", handlers.Browser.HandlePutBrowserSettings)
	apiRoutes.GET("/settings/jianying-draft", handlers.Settings.HandleJianyingDraftSettings)
	apiRoutes.PUT("/settings/jianying-draft", handlers.Settings.HandlePutJianyingDraftSettings)
	apiRoutes.GET("/settings/canvas-nodes", handlers.Settings.HandleCanvasNodeSettings)
	apiRoutes.PUT("/settings/canvas-nodes", handlers.Settings.HandlePutCanvasNodeSettings)
	apiRoutes.GET("/settings/codex-runtime", handlers.Settings.HandleCodexRuntime)
	apiRoutes.PUT("/settings/codex-runtime", handlers.Settings.HandlePutCodexRuntime)
	apiRoutes.GET("/settings/codex-account", handlers.Settings.HandleCodexAccount)
	apiRoutes.POST("/settings/codex-account/import", handlers.Settings.HandleImportLocalCodex)
	apiRoutes.POST("/settings/codex-account/login", handlers.Settings.HandlePostCodexAccountLogin)
	apiRoutes.GET("/settings/codex-account/login/:loginId", handlers.Settings.HandleCodexAccountLogin)
	apiRoutes.DELETE("/settings/codex-account/login/:loginId", handlers.Settings.HandleDeleteCodexAccountLogin)
	apiRoutes.DELETE("/settings/codex-account", handlers.Settings.HandleDeleteCodexAccount)
	apiRoutes.GET("/settings/codex-relay", handlers.Settings.HandleCodexRelaySettings)
	apiRoutes.PUT("/settings/codex-relay", handlers.Settings.HandlePutCodexRelaySettings)
	apiRoutes.PUT("/settings/codex-relay/channel", handlers.Settings.HandlePutCodexRelayChannel)
	apiRoutes.POST("/settings/codex-relay/check", handlers.Settings.HandleCheckCodexRelaySettings)
	apiRoutes.PUT(
		"/settings/codex-relay/profiles/:profileId/api-key",
		handlers.Settings.HandlePutCodexRelayProfileAPIKey,
	)
	apiRoutes.DELETE(
		"/settings/codex-relay/profiles/:profileId/api-key",
		handlers.Settings.HandleDeleteCodexRelayProfileAPIKey,
	)
	apiRoutes.GET("/settings/runtime/source-settings", handlers.RuntimeSettings.HandleGetRuntimeSourceSettings)
	apiRoutes.PATCH(
		"/settings/runtime/source-settings/active-profile",
		handlers.RuntimeSettings.HandlePatchRuntimeActiveProfile,
	)
	apiRoutes.PATCH(
		"/settings/runtime/source-settings/official-fallback",
		handlers.RuntimeSettings.HandlePatchRuntimeOfficialFallback,
	)
	apiRoutes.POST(
		"/settings/runtime/source-settings/reset",
		handlers.RuntimeSettings.HandlePostRuntimeSourceReset,
	)
	apiRoutes.PUT(
		"/settings/runtime/source-settings/:sectionId",
		handlers.RuntimeSettings.HandlePutRuntimeSourceSection,
	)
	apiRoutes.GET("/settings/runtime/workspace", handlers.RuntimeSettings.HandleGetRuntimeWorkspace)
	apiRoutes.PUT("/settings/runtime/workspace", handlers.RuntimeSettings.HandlePutRuntimeWorkspace)
	apiRoutes.DELETE("/settings/runtime/workspace", handlers.RuntimeSettings.HandleDeleteRuntimeWorkspace)
	apiRoutes.GET("/settings/model-platforms", handlers.Settings.HandleModelPlatforms)
	apiRoutes.GET("/settings/custom-providers", handlers.Settings.HandleCustomProviders)
	apiRoutes.GET("/settings/custom-providers/template", handlers.Settings.HandleCustomProviderTemplate)
	apiRoutes.GET("/settings/custom-providers/schema", handlers.Settings.HandleCustomProviderSchema)
	apiRoutes.GET("/settings/custom-providers/:id/export", handlers.Settings.HandleExportCustomProvider)
	apiRoutes.POST("/settings/custom-providers", handlers.Settings.HandleSaveCustomProvider)
	apiRoutes.POST("/settings/custom-providers/validate", handlers.Settings.HandleValidateCustomProvider)
	apiRoutes.POST("/settings/custom-providers/discover-models", handlers.Settings.HandleDiscoverCustomModels)
	apiRoutes.POST("/settings/custom-providers/dsh-sync", handlers.Settings.HandleSyncDSHProviders)
	apiRoutes.PUT("/settings/custom-providers/:id", handlers.Settings.HandleSaveCustomProvider)
	apiRoutes.DELETE("/settings/custom-providers/:id", handlers.Settings.HandleDeleteCustomProvider)
	apiRoutes.PUT("/settings/custom-providers/:id/api-key", handlers.Settings.HandleCustomProviderKey)
	apiRoutes.DELETE("/settings/custom-providers/:id/api-key", handlers.Settings.HandleCustomProviderKey)
	apiRoutes.POST("/settings/custom-providers/:id/test", handlers.Settings.HandleTestCustomProvider)
	apiRoutes.GET("/settings/generation/providers", handlers.Settings.HandleGenerationProviders)
	apiRoutes.PUT("/settings/generation/providers/:providerId", handlers.Settings.HandlePutGenerationProviderSettings)
	apiRoutes.GET("/settings/api-keys", handlers.Settings.HandleAPIKeys)
	apiRoutes.PUT("/settings/api-keys/:provider", handlers.Settings.HandlePutAPIKey)
	apiRoutes.DELETE("/settings/api-keys/:provider", handlers.Settings.HandleDeleteAPIKey)
	apiRoutes.POST("/settings/api-keys/:provider/login", handlers.Settings.HandlePostProviderLogin)
	apiRoutes.POST(
		"/settings/api-keys/:provider/login/check",
		handlers.Settings.HandlePostProviderLoginCheck,
	)
	apiRoutes.GET(
		"/settings/agent-model-profiles",
		handlers.Settings.HandleAgentModelProfiles,
	)
	apiRoutes.POST(
		"/settings/agent-model-profiles",
		handlers.Settings.HandlePostAgentModelProfile,
	)
	apiRoutes.PATCH(
		"/settings/agent-model-profiles/:profileId",
		handlers.Settings.HandlePatchAgentModelProfile,
	)
	apiRoutes.DELETE(
		"/settings/agent-model-profiles/:profileId",
		handlers.Settings.HandleDeleteAgentModelProfile,
	)
	apiRoutes.PUT(
		"/settings/agent-model-profiles/:profileId/default",
		handlers.Settings.HandlePutAgentModelProfileDefault,
	)
	apiRoutes.PUT(
		"/settings/agent-model-profiles/:profileId/api-key",
		handlers.Settings.HandlePutAgentModelProfileAPIKey,
	)
	apiRoutes.DELETE(
		"/settings/agent-model-profiles/:profileId/api-key",
		handlers.Settings.HandleDeleteAgentModelProfileAPIKey,
	)
	apiRoutes.GET("/codex-relay/*path", handlers.Settings.HandleCodexRelayProxy)
	apiRoutes.POST("/codex-relay/*path", handlers.Settings.HandleCodexRelayProxy)
	apiRoutes.DELETE("/codex-relay/*path", handlers.Settings.HandleCodexRelayProxy)
}

func registerGenerationRoutes(apiRoutes *gin.RouterGroup, handlers Handlers) {
	apiRoutes.GET("/generation/prompt-optimizations", handlers.GenerationTasks.HandlePromptOptimizationHistory)
	apiRoutes.GET("/generation/models", handlers.GenerationTasks.HandleGenerationModels)
	apiRoutes.GET("/generation/text-executors", handlers.GenerationTasks.HandleTextExecutors)
	apiRoutes.GET("/generation/text-agents", handlers.GenerationTasks.HandleLocalTextAgents)
	apiRoutes.POST("/generation/voice-preview", handlers.GenerationTasks.HandleGenerationVoicePreview)
	apiRoutes.GET(
		"/generation/voice-previews/:routeId/:voiceId",
		handlers.GenerationTasks.HandleGenerationVoicePreviewContent,
	)
	apiRoutes.GET(
		"/generation/style-previews/:presetId",
		handlers.GenerationTasks.HandleGenerationStylePreviewContent,
	)
	apiRoutes.GET("/generation/sessions", handlers.GenerationTasks.HandleGenerationConversations)
	apiRoutes.POST("/generation/sessions", handlers.GenerationTasks.HandleCreateGenerationConversation)
	apiRoutes.DELETE(
		"/generation/sessions/:sessionId",
		handlers.GenerationTasks.HandleDeleteGenerationConversation,
	)
	apiRoutes.GET(
		"/generation/sessions/:sessionId/preferences",
		handlers.GenerationPreferences.HandleGenerationPreferences,
	)
	apiRoutes.PUT(
		"/generation/sessions/:sessionId/preferences",
		handlers.GenerationPreferences.HandlePutGenerationPreferences,
	)
	apiRoutes.GET(
		"/generation/projects/:projectId/presets",
		handlers.GenerationPresets.HandleGenerationPresets,
	)
	apiRoutes.PUT(
		"/generation/projects/:projectId/presets",
		handlers.GenerationPresets.HandlePutGenerationPreset,
	)
	apiRoutes.DELETE(
		"/generation/projects/:projectId/presets/:presetId",
		handlers.GenerationPresets.HandleDeleteGenerationPreset,
	)
	apiRoutes.GET(
		"/generation/sessions/:sessionId/tasks",
		handlers.GenerationTasks.HandleGenerationSessionTasks,
	)
	apiRoutes.POST(
		"/generation/sessions/:sessionId/media-assets/import",
		handlers.GenerationTasks.HandleImportGenerationMediaAssets,
	)
	apiRoutes.POST(
		"/generation/sessions/:sessionId/messages",
		handlers.GenerationTasks.HandleGenerationMessage,
	)
	apiRoutes.POST("/generation/text/complete", handlers.GenerationText.HandleCompleteText)
	apiRoutes.POST(
		"/generation/sessions/:sessionId/messages/optimize-and-generate",
		handlers.GenerationTasks.HandlePromptOptimizedGenerationMessage,
	)
	apiRoutes.POST("/generation/batches", handlers.GenerationTasks.HandleCreateGenerationBatch)
	apiRoutes.POST("/generation/batches/:batchId/resume", handlers.GenerationTasks.HandleResumeGenerationBatch)
	apiRoutes.GET(
		"/generation/batches/:batchId/tasks",
		handlers.GenerationTasks.HandleGenerationBatchTasks,
	)
	apiRoutes.POST(
		"/generation/batches/:batchId/cancel",
		handlers.GenerationTasks.HandleCancelGenerationBatch,
	)
	apiRoutes.POST(
		"/generation/sessions/:sessionId/messages/stream",
		handlers.GenerationTasks.HandleGenerationTextStream,
	)
	registerGenerationNotificationRoutes(apiRoutes, handlers.GenerationTasks, true)
	// 跨项目待确认汇总：与 /agent/selections 等项目内接口不同，它必须挂在全局
	// 路由组上，否则用户在其他项目时看不到别的项目正在等他确认。
	apiRoutes.GET("/agent/attention", handlers.AgentAttention.HandleListAgentAttention)
	apiRoutes.GET("/generation/tasks", handlers.GenerationTasks.HandleGenerationTasks)
	apiRoutes.GET("/generation/tasks/:taskId", handlers.GenerationTasks.HandleGenerationTask)
	apiRoutes.POST(
		"/generation/tasks/:taskId/cancel",
		handlers.GenerationTasks.HandleCancelGenerationTask,
	)
	apiRoutes.POST(
		"/generation/tasks/:taskId/retry",
		handlers.GenerationTasks.HandleRetryGenerationTask,
	)
	apiRoutes.POST(
		"/generation/tasks/:taskId/reconcile",
		handlers.GenerationTasks.HandleReconcileGenerationTask,
	)
	apiRoutes.PATCH(
		"/generation/tasks/:taskId/assets/:assetIndex",
		handlers.GenerationTasks.HandleUpdateGenerationTaskAsset,
	)
	apiRoutes.DELETE(
		"/generation/tasks/:taskId/assets/:assetIndex",
		handlers.GenerationTasks.HandleDeleteGenerationTaskAsset,
	)
	apiRoutes.DELETE(
		"/generation/tasks/:taskId",
		handlers.GenerationTasks.HandleDeleteGenerationTask,
	)
	apiRoutes.GET(
		"/generation/tasks/:taskId/result",
		handlers.GenerationTasks.HandleGenerationVideo,
	)
}

func registerWorkflowRoutes(apiRoutes *gin.RouterGroup, handlers Handlers) {
	apiRoutes.GET("/workflows", handlers.Workflows.HandleListWorkflows)
	apiRoutes.POST("/workflows", handlers.Workflows.HandleCreateWorkflow)
	apiRoutes.GET("/workflows/:id", handlers.Workflows.HandleGetWorkflow)
	apiRoutes.PUT("/workflows/:id", handlers.Workflows.HandleUpdateWorkflow)
	apiRoutes.DELETE("/workflows/:id", handlers.Workflows.HandleDeleteWorkflow)
	apiRoutes.GET("/workflow-templates", handlers.Workflows.HandleListWorkflowTemplates)
	if handlers.WorkflowRun != nil {
		apiRoutes.GET("/flow-runs", handlers.WorkflowRun.ListRuns)
		apiRoutes.POST("/flow-runs", handlers.WorkflowRun.StartRun)
		apiRoutes.GET("/flow-runs/:runId", handlers.WorkflowRun.GetRun)
		apiRoutes.POST("/flow-runs/:runId/stages/:stageId/report", handlers.WorkflowRun.ReportStage)
		apiRoutes.POST("/flow-runs/:runId/stages/:stageId/confirm", handlers.WorkflowRun.ConfirmStage)
		apiRoutes.POST("/flow-runs/:runId/stages/:stageId/reroll", handlers.WorkflowRun.RerollStage)
		apiRoutes.POST("/flow-runs/:runId/cancel", handlers.WorkflowRun.CancelRun)
	}
	if handlers.WorkflowExecution != nil {
		apiRoutes.POST("/workflows/:id/execute", handlers.WorkflowExecution.ExecuteWorkflow)
		apiRoutes.GET("/workflows/:id/executions/:execId", handlers.WorkflowExecution.GetExecution)
		apiRoutes.DELETE("/workflows/:id/executions/:execId", handlers.WorkflowExecution.CancelExecution)
		apiRoutes.POST("/workflows/:id/executions/:execId/retry", handlers.WorkflowExecution.RetryExecution)
		apiRoutes.POST("/workflows/outputs", handlers.WorkflowExecution.CreateOutputBinding)
		apiRoutes.GET("/workflows/:id/outputs", handlers.WorkflowExecution.ListOutputBindings)
		apiRoutes.PATCH("/workflows/outputs/:id", handlers.WorkflowExecution.UpdateOutputBinding)
		apiRoutes.DELETE("/workflows/outputs/:id", handlers.WorkflowExecution.DeleteOutputBinding)
		apiRoutes.POST("/workflows/:id/outputs/main", handlers.WorkflowExecution.SetMainBinding)
		apiRoutes.POST("/workflows/assets", handlers.WorkflowExecution.RegisterAsset)
		apiRoutes.GET("/workflows/:id/assets", handlers.WorkflowExecution.ListWorkflowAssets)
		apiRoutes.GET("/workflows/:id/nodes/:nodeId/assets", handlers.WorkflowExecution.ListNodeAssets)
		apiRoutes.DELETE("/workflows/assets/:id", handlers.WorkflowExecution.DeleteAsset)
		apiRoutes.POST("/workflows/nodes/execute", handlers.WorkflowExecution.ExecuteNode)
		apiRoutes.GET("/workflows/:id/nodes/:nodeId/task", handlers.WorkflowExecution.GetNodeTask)
		apiRoutes.GET("/workflows/:id/tasks", handlers.WorkflowExecution.ListNodeTasks)
		apiRoutes.PATCH("/workflows/tasks/:id/status", handlers.WorkflowExecution.UpdateNodeTaskStatus)
	}
}

func registerProjectRoutes(projectRoutes *gin.RouterGroup, handlers Handlers) {
	projectRoutes.PATCH("", handlers.Projects.HandleUpdateProject)
	projectRoutes.DELETE("", handlers.Projects.HandleDeleteProject)
	projectRoutes.POST("/director-stage/plan", handlers.DirectorStage.HandleGeneratePlan)
	projectRoutes.POST("/archive", handlers.Projects.HandleArchiveProject)
	projectRoutes.POST("/restore", handlers.Projects.HandleRestoreProject)
	projectRoutes.DELETE("/permanent", handlers.Projects.HandlePermanentlyDeleteProject)
	projectRoutes.POST("/package/export", handlers.ProjectTransfers.HandleExport)
	projectRoutes.GET("/billing/summary", handlers.Billing.HandleProjectBillingSummary)
	projectRoutes.GET("/config", handlers.ProjectConfigs.HandleGetProjectConfig)
	projectRoutes.PATCH("/config", handlers.ProjectConfigs.HandlePatchProjectConfig)
	projectRoutes.POST("/style-references/restore", handlers.ProjectConfigs.HandleRestoreProjectStyleReferences)
	projectRoutes.GET("/brief", handlers.ProjectBriefs.HandleGetProjectBrief)
	projectRoutes.PUT("/brief", handlers.ProjectBriefs.HandlePutProjectBrief)
	projectRoutes.GET("/assets", handlers.ProjectAssets.HandleProjectAssets)
	projectRoutes.POST("/assets", handlers.ProjectAssets.HandleUploadProjectAsset)
	projectRoutes.GET("/assets/:assetId/content", handlers.ProjectAssets.HandleProjectAssetContent)
	projectRoutes.PUT("/assets/:assetId", handlers.ProjectAssets.HandleUpdateProjectAsset)
	projectRoutes.DELETE("/assets/:assetId", handlers.ProjectAssets.HandleDeleteProjectAsset)
	projectRoutes.GET("/media-assets", handlers.MediaAssets.HandleProjectMediaAssets)
	projectRoutes.GET("/asset-library-folders", handlers.MediaAssets.HandleProjectLibraryFolders)
	projectRoutes.GET("/asset-library-folders/layout", handlers.MediaAssets.HandleProjectLibraryFolderLayout)
	projectRoutes.POST("/asset-library-folders", handlers.MediaAssets.HandleCreateProjectLibraryFolder)
	projectRoutes.PUT("/asset-library-folders/:folderId", handlers.MediaAssets.HandleRenameProjectLibraryFolder)
	projectRoutes.DELETE("/asset-library-folders/:folderId", handlers.MediaAssets.HandleDeleteProjectLibraryFolder)
	projectRoutes.PATCH("/asset-library-folders/:folderId", handlers.MediaAssets.HandleReparentProjectLibraryFolder)
	projectRoutes.POST("/media-assets", handlers.MediaAssets.HandleUploadProjectMediaAsset)
	projectRoutes.POST("/media-assets/:assetId/process", handlers.MediaAssets.HandleProcessMediaAsset)
	projectRoutes.POST("/media-assets/:assetId/upscale", handlers.Upscale.HandleStartUpscale)
	projectRoutes.GET("/upscale-jobs/:jobId", handlers.Upscale.HandleUpscaleJob)
	projectRoutes.DELETE("/upscale-jobs/:jobId", handlers.Upscale.HandleCancelUpscaleJob)
	projectRoutes.POST("/media-assets/scan", handlers.MediaAssets.HandleScanProjectMediaAssets)
	projectRoutes.GET("/media-assets/:assetId/content", handlers.MediaAssets.HandleProjectMediaAssetContent)
	projectRoutes.GET("/media-assets/:assetId/poster", handlers.MediaAssets.HandleProjectMediaAssetPoster)
	projectRoutes.PUT("/media-assets/:assetId", handlers.MediaAssets.HandleUpdateProjectMediaAsset)
	projectRoutes.DELETE("/media-assets/:assetId", handlers.MediaAssets.HandleDeleteProjectMediaAsset)
	projectRoutes.POST("/media-assets/:assetId/trash", handlers.MediaAssets.HandleTrashProjectMediaAsset)
	projectRoutes.POST("/media-assets/:assetId/restore", handlers.MediaAssets.HandleRestoreProjectMediaAsset)
	projectRoutes.GET("/media-assets/:assetId/references", handlers.MediaAssets.HandleProjectMediaAssetReferences)
	projectRoutes.POST("/asset-catalog/use", handlers.MediaAssets.HandleProjectAssetCatalogUse)
	projectRoutes.GET(
		"/generation/selected-assets",
		handlers.GenerationTasks.HandleSelectedGenerationAssets,
	)
	projectRoutes.POST(
		"/generation/selected-assets",
		handlers.GenerationTasks.HandleUpdateSelectedGenerationAsset,
	)
	projectRoutes.DELETE(
		"/generation/selected-assets/:selectedAssetId",
		handlers.GenerationTasks.HandleDeleteSelectedGenerationAsset,
	)
	projectRoutes.GET(
		"/document-section-reference-images",
		handlers.GenerationTasks.HandleListSectionReferenceImages,
	)
	projectRoutes.PUT(
		"/documents/:documentId/sections/:sectionId/reference-images",
		handlers.GenerationTasks.HandlePutSectionReferenceImages,
	)
	registerWorkspaceRoutes(projectRoutes, handlers)
	registerAgentRoutes(projectRoutes, handlers)
	registerProjectGenerationNotificationRoutes(projectRoutes, handlers.GenerationTasks)
}

func registerWorkspaceRoutes(projectRoutes *gin.RouterGroup, handlers Handlers) {
	projectRoutes.GET("/workspace/state", handlers.Workspace.HandleGetWorkspaceState)
	projectRoutes.GET("/workspace/events", handlers.WorkspaceEvents.HandleWorkspaceEvents)
	projectRoutes.PUT("/workspace/state", handlers.Workspace.HandlePutWorkspaceState)
	projectRoutes.GET("/workspace/folders", handlers.Workspace.HandleListDocumentFolders)
	projectRoutes.POST("/workspace/folders", handlers.Workspace.HandleCreateDocumentFolder)
	projectRoutes.PATCH(
		"/workspace/folders/:folderId",
		handlers.Workspace.HandleUpdateDocumentFolder,
	)
	projectRoutes.DELETE(
		"/workspace/folders/:folderId",
		handlers.Workspace.HandleDeleteDocumentFolder,
	)
	projectRoutes.GET("/workspace/documents", handlers.Workspace.HandleListWorkspaceDocuments)
	projectRoutes.POST("/workspace/documents", handlers.Workspace.HandleCreateWorkspaceDocument)
	projectRoutes.GET("/workspace/resources", handlers.Workspace.HandleListWorkspaceDocumentResources)
	projectRoutes.GET(
		"/workspace/storyboard-video-resources",
		handlers.GenerationTasks.HandleStoryboardVideoResources,
	)
	projectRoutes.GET("/workspace/sections", handlers.Workspace.HandleListProjectSections)
	projectRoutes.POST("/workspace/sections/reconcile", handlers.Workspace.HandleReconcileProjectSections)
	projectRoutes.GET(
		"/workspace/documents/:documentId/history",
		handlers.Workspace.HandleListDocumentHistory,
	)
	projectRoutes.GET(
		"/workspace/documents/:documentId/history/:commitHash",
		handlers.Workspace.HandleGetDocumentHistoryVersion,
	)
	projectRoutes.GET(
		"/workspace/documents/:documentId/history/:commitHash/diff",
		handlers.Workspace.HandleGetDocumentHistoryDiff,
	)
	projectRoutes.POST(
		"/workspace/documents/:documentId/history/:commitHash/restore",
		handlers.Workspace.HandleRestoreDocumentHistoryVersion,
	)
	projectRoutes.GET(
		"/workspace/documents/:documentId",
		handlers.Workspace.HandleGetWorkspaceDocument,
	)
	projectRoutes.PATCH(
		"/workspace/documents/:documentId/section-mention",
		handlers.Workspace.HandleUpdateWorkspaceDocumentSectionMention,
	)
	projectRoutes.PATCH(
		"/workspace/documents/:documentId",
		handlers.Workspace.HandleUpdateWorkspaceDocument,
	)
	projectRoutes.DELETE(
		"/workspace/documents/:documentId",
		handlers.Workspace.HandleDeleteWorkspaceDocument,
	)
	projectRoutes.GET(
		"/workspace/episodes/:documentId",
		handlers.Workspace.HandleGetEpisodeTimelineState,
	)
	projectRoutes.GET(
		"/workspace/episodes/:documentId/resolved",
		handlers.Workspace.HandleGetResolvedEpisodeTimelineState,
	)
	projectRoutes.GET(
		"/workspace/episodes/:documentId/preview.mp4",
		handlers.EpisodePreview.HandleEpisodePreviewStream,
	)
	projectRoutes.POST(
		"/workspace/episodes/:documentId/export.mp4",
		handlers.EpisodeExport.HandleEpisodeExportVideo,
	)
	projectRoutes.POST(
		"/workspace/episodes/:documentId/jianying-draft",
		handlers.JianyingDraft.HandleExportEpisodeJianyingDraft,
	)
	projectRoutes.PUT(
		"/workspace/episodes/:documentId",
		handlers.Workspace.HandlePutEpisodeTimelineState,
	)
}

func registerAgentRoutes(projectRoutes *gin.RouterGroup, handlers Handlers) {
	projectRoutes.GET(
		"/agent/document-tool-approvals",
		handlers.DocumentToolApprovals.HandleListDocumentToolApprovals,
	)
	projectRoutes.POST(
		"/agent/document-tool-approvals/:approvalId/decision",
		handlers.DocumentToolApprovals.HandleDecideDocumentToolApproval,
	)
	projectRoutes.GET(
		"/agent/selections",
		handlers.AgentSelections.HandleListAgentSelections,
	)
	projectRoutes.GET(
		"/agent/selections/:selectionId",
		handlers.AgentSelections.HandleGetAgentSelection,
	)
	projectRoutes.POST(
		"/agent/selections/:selectionId/decision",
		handlers.AgentSelections.HandleDecideAgentSelection,
	)
	projectRoutes.POST(
		"/agent/sessions/:sessionId/permission-requests/:requestId/decision",
		handlers.AgentPermissions.HandleDecideAgentPermission,
	)
	projectRoutes.GET("/agent/chat", handlers.AgentChat.HandleGetAgentChat)
	projectRoutes.GET("/agent/sessions/:sessionId/chat", handlers.AgentChat.HandleGetAgentSessionChat)
	projectRoutes.POST("/agent/chat/messages", handlers.AgentChat.HandleAppendAgentChat)
	projectRoutes.DELETE("/agent/chat", handlers.AgentChat.HandleDeleteAgentChat)
	projectRoutes.GET("/agent/runtime-config", handlers.AgentRuntime.HandleAgentRuntimeConfig)
	projectRoutes.GET("/agent/sessions", handlers.AgentSessions.HandleListAgentSessions)
	projectRoutes.GET("/agent/sessions/archived", handlers.AgentSessions.HandleListArchivedAgentSessions)
	projectRoutes.GET("/agent/sessions/running", handlers.AgentSessions.HandleListRunningAgentSessions)
	projectRoutes.POST("/agent/sessions", handlers.AgentSessions.HandleCreateSession)
	projectRoutes.GET(
		"/agent/sessions/:sessionId/status",
		handlers.AgentSessions.HandleAgentSessionStatus,
	)
	projectRoutes.POST(
		"/agent/sessions/:sessionId/cancel",
		handlers.AgentSessions.HandleCancelAgentSession,
	)
	projectRoutes.POST("/agent/sessions/:sessionId/archive", handlers.AgentSessions.HandleArchiveAgentSession)
	projectRoutes.POST("/agent/sessions/:sessionId/restore", handlers.AgentSessions.HandleRestoreAgentSession)
	projectRoutes.DELETE("/agent/sessions/:sessionId", handlers.AgentSessions.HandleDeleteAgentSession)
	projectRoutes.POST(
		"/agent/sessions/:sessionId/messages",
		handlers.AgentMessages.HandleAgentMessage,
	)
	projectRoutes.GET("/agent/sessions/:sessionId/events", handlers.AgentEvents.HandleAgentEvents)
	projectRoutes.POST(
		"/agent/document-operations",
		handlers.DocumentOperations.HandleDocumentOperations,
	)
	projectRoutes.POST(
		"/agent/document-operations/test",
		handlers.DocumentOperations.HandleTestDocumentOperations,
	)
}

func registerGenerationNotificationRoutes(routes *gin.RouterGroup, handler httphandlers.GenerationTasks, includeIndividualReadRoute bool) {
	routes.GET("/generation/notifications", handler.HandleGenerationNotifications)
	routes.PATCH(
		"/generation/notifications/read",
		handler.HandleMarkAllGenerationNotificationsRead,
	)
	routes.GET(
		"/generation/notifications/events",
		handler.HandleGenerationNotificationEvents,
	)
	if !includeIndividualReadRoute {
		return
	}
	routes.PATCH(
		"/generation/notifications/:notificationId/read",
		handler.HandleMarkGenerationNotificationRead,
	)
}

func registerProjectGenerationNotificationRoutes(routes *gin.RouterGroup, handler httphandlers.GenerationTasks) {
	routes.GET("/generation/notifications", handler.HandleProjectGenerationNotifications)
	routes.PATCH(
		"/generation/notifications/read",
		handler.HandleMarkAllProjectGenerationNotificationsRead,
	)
	routes.GET(
		"/generation/notifications/events",
		handler.HandleProjectGenerationNotificationEvents,
	)
}
