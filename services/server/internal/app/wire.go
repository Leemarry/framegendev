package app

import (
	"context"
	"errors"
	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/codexapp"
	servicecodex "github.com/mediago-dev/mediago-drama/services/server/internal/service/codex"
	"log/slog"
	"net"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"

	corepricing "github.com/mediago-dev/mediago-drama/packages/core/pkg/pricing"
	draftlib "github.com/mediago-dev/mediago-drama/packages/jianyingdraft/pkg/jianyingdraft"
	appagent "github.com/mediago-dev/mediago-drama/services/server/internal/app/agent"
	appevents "github.com/mediago-dev/mediago-drama/services/server/internal/app/events"
	appworkspace "github.com/mediago-dev/mediago-drama/services/server/internal/app/workspace"
	corecapability "github.com/mediago-dev/mediago-drama/services/server/internal/capability"
	platformprotectedpack "github.com/mediago-dev/mediago-drama/services/server/internal/platform/protectedpack"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
	serviceacp "github.com/mediago-dev/mediago-drama/services/server/internal/service/acp"
	serviceagent "github.com/mediago-dev/mediago-drama/services/server/internal/service/agent"
	serviceattention "github.com/mediago-dev/mediago-drama/services/server/internal/service/attention"
	servicebilling "github.com/mediago-dev/mediago-drama/services/server/internal/service/billing"
	servicebrowser "github.com/mediago-dev/mediago-drama/services/server/internal/service/browserdata"
	servicecapability "github.com/mediago-dev/mediago-drama/services/server/internal/service/capability"
	servicecodexskill "github.com/mediago-dev/mediago-drama/services/server/internal/service/codexskill"
	servicedshacp "github.com/mediago-dev/mediago-drama/services/server/internal/service/dshacp"
	serviceepisodeexport "github.com/mediago-dev/mediago-drama/services/server/internal/service/episodeexport"
	servicegeneration "github.com/mediago-dev/mediago-drama/services/server/internal/service/generation"
	servicejianyingdraft "github.com/mediago-dev/mediago-drama/services/server/internal/service/jianyingdraft"
	servicemedia "github.com/mediago-dev/mediago-drama/services/server/internal/service/media"
	serviceprojectasset "github.com/mediago-dev/mediago-drama/services/server/internal/service/projectasset"
	serviceprompt "github.com/mediago-dev/mediago-drama/services/server/internal/service/prompt"
	servicepromptlibrary "github.com/mediago-dev/mediago-drama/services/server/internal/service/promptlibrary"
	servicepromptpack "github.com/mediago-dev/mediago-drama/services/server/internal/service/promptpack"
	serviceprompttemplates "github.com/mediago-dev/mediago-drama/services/server/internal/service/prompttemplates"
	serviceruntimeinstall "github.com/mediago-dev/mediago-drama/services/server/internal/service/runtimeinstall"
	serviceselection "github.com/mediago-dev/mediago-drama/services/server/internal/service/selection"
	servicesettings "github.com/mediago-dev/mediago-drama/services/server/internal/service/settings"
	serviceskill "github.com/mediago-dev/mediago-drama/services/server/internal/service/skill"
	servicetextcompletion "github.com/mediago-dev/mediago-drama/services/server/internal/service/textcompletion"
	serviceupscale "github.com/mediago-dev/mediago-drama/services/server/internal/service/upscale"
	serviceworkflow "github.com/mediago-dev/mediago-drama/services/server/internal/service/workflow"
	serviceworkspaceevent "github.com/mediago-dev/mediago-drama/services/server/internal/service/workspaceevent"
)

func newAPIHandler(config Config) *apiHandler {
	shutdownCtx, shutdownCancel := context.WithCancel(context.Background())
	workspaceState := appworkspace.NewStateService(config.WorkspaceDir)
	config.WorkspaceDir = workspaceState.Dir()
	settingsDBPath := config.SettingsDBPath
	if settingsDBPath == "" {
		settingsDBPath = workspaceState.SettingsDatabasePath()
	}
	mediaDir := config.MediaDir
	if mediaDir == "" {
		mediaDir = workspaceState.LibraryAssetsDir()
	}

	backendService := serviceagent.NewAgentBackendServiceWithBinDir(config.ACPCommand, config.AgentBinDir, config.AgentID)
	backendService.SetCodeBuddyPath(config.CodeBuddyPath)
	backendService.SetDSHConfig(config.DSHCommand, config.DSHProfile, config.DSHHome)
	buildPrompt := func(request agentRunRequest) string {
		return buildACPPromptWithMaxSectionChars(request, config.PromptMaxSectionChars)
	}
	runner := config.agentRunner
	if runner == nil {
		runner = appagent.NewACPRunnerWithDocumentMCPConfigPathAndArgv(
			config.ACPCommand,
			config.WorkspaceDir,
			config.DocumentMCPConfigPath,
			buildPrompt,
			backendService.ActiveCommand,
			backendService.ActiveArgv,
		)
	}
	if configurableRunner, ok := runner.(interface {
		SetBackendSelectionProvider(func() (string, []string, error))
	}); ok {
		configurableRunner.SetBackendSelectionProvider(backendService.ActiveRuntime)
	}
	// 会话回顾数据源：续接对话的 ACP 会话无法复用（换模型/上游会话失效）时，
	// runner 用它取本会话聊天记录和已确认的选择决定，回放进重建会话的 prompt。
	buildSessionRecap := func(ctx context.Context, request agentRunRequest) string {
		if ctx.Err() != nil {
			return ""
		}
		chat, err := workspaceState.LoadAgentChat(request.ProjectID, request.SessionID)
		if err != nil {
			return ""
		}
		decisionLines := []string{}
		if selections := workspaceState.StateService().Selections; selections != nil {
			if decided, err := selections.ListDecidedBySession(request.ProjectID, request.SessionID, 12); err == nil {
				for _, record := range decided {
					if line := serviceselection.FormatDecisionLine(record); line != "" {
						decisionLines = append(decisionLines, line)
					}
				}
			}
		}
		return serviceacp.BuildACPSessionRecap(chat.Messages, request.Prompt, decisionLines)
	}
	if recapAware, ok := runner.(interface {
		SetSessionRecapBuilder(serviceacp.SessionRecapBuilder)
	}); ok {
		recapAware.SetSessionRecapBuilder(buildSessionRecap)
	} else {
		// 断言失败必须可见：否则回顾功能无声关闭，回归会伪装成模型行为问题。
		slog.Warn("agent runner does not accept a session recap builder; session rebuilds will lose context")
	}
	documentRunner := config.documentOperationRunner
	if documentRunner == nil {
		documentRunner = mockDocumentOperationRunner{}
	}
	agentRunTimeout := config.AgentRunTimeout
	if agentRunTimeout <= 0 {
		agentRunTimeout = defaultAgentRunTimeout
	}
	agentBridgeToken := strings.TrimSpace(config.AgentBridgeToken)
	if agentBridgeToken == "" {
		agentBridgeToken = mustRandomID("bridge")
	}

	settingsRepos, settingsReposErr := repository.OpenSettingsRepositories(settingsDBPath)
	var settingsMigrationErr error
	var backendPathsErr error
	if settingsReposErr == nil && config.SettingsDBPath == "" {
		settingsMigrationErr = migrateDefaultSettingsDB(
			settingsRepos.DB,
			workspaceState.DatabasePath(),
			settingsDBPath,
		)
	}
	workspaceRepos, workspaceReposErr := repository.OpenWorkspaceRepositories(workspaceState.DatabasePath())
	if settingsReposErr == nil && settingsRepos.AppSettings != nil {
		backendPathsErr = backendService.ConfigurePathStore(settingsRepos.AppSettings)
		// The active agent backend is remembered across restarts; a stale id
		// (backend removed from the build) falls back to the configured default.
		if saved, ok, err := settingsRepos.AppSettings.GetAppSetting(serviceagent.ActiveBackendSettingKey); err == nil && ok {
			if restoreErr := backendService.RestoreActive(saved); restoreErr != nil {
				_ = settingsRepos.AppSettings.ClearAppSetting(serviceagent.ActiveBackendSettingKey)
			}
		}
		backendService.SetActivePersister(func(id string) error {
			return settingsRepos.AppSettings.SetAppSetting(serviceagent.ActiveBackendSettingKey, id)
		})
	}
	settings := servicesettings.NewSettingsWithStores(
		settingsRepos.APIKeys,
		settingsRepos.AgentModelProfiles,
		settingsRepos.AppSettings,
	)
	runtimeSettings := serviceruntimeinstall.NewService(
		settingsRepos.AppSettings,
		filepath.Join(workspaceState.Dir(), ".mediago-drama", "runtime"),
	)
	settings.SetJimengCLIPaths(config.JimengBinPath, config.JimengBinDir)
	settings.SetLibTVCLIPaths(config.LibTVBinPath, config.LibTVBinDir)
	settings.SetPippitCLIPaths(config.PippitBinPath, config.PippitBinDir)
	settings.SetModelPlatforms(config.ModelPlatforms)
	settings.SetGenerationCLIs(config.GenerationCLIs)
	settings.SetMediagoBaseURL(config.MediagoBaseURL)
	// 供应商以 DSH 应用为唯一来源：启动时对齐一次，之后每次读取供应商列表都会
	// 按 profile/凭据文件的指纹判断要不要再对齐，所以用户改完 DSH 不用回设置页。
	// 失败只记日志，不挡启动。
	if home := strings.TrimSpace(config.DSHHome); home != "" {
		settings.SetDSHHomeDir(home)
	}
	if config.DSHProviderSync {
		settings.EnableDSHProviderSync()
		if result, err := settings.SyncDSHProviders(context.Background()); err != nil {
			slog.Warn("syncing providers from the DSH app failed", "error", err)
		} else if len(result.Added) > 0 || len(result.Updated) > 0 || len(result.Removed) > 0 {
			slog.Info(
				"synced providers from the DSH app",
				"added", result.Added,
				"updated", result.Updated,
				"removed", result.Removed,
			)
		}
	}
	codexSkills := servicecodexskill.NewService(
		workspaceState.Dir(),
		func(ctx context.Context) (servicecodexskill.RuntimeHomeDescriptor, error) {
			descriptor, err := settings.DescribeCodexRuntimeHome(ctx, workspaceState.Dir())
			if err != nil {
				return servicecodexskill.RuntimeHomeDescriptor{}, err
			}
			return servicecodexskill.RuntimeHomeDescriptor{
				CodexHome: descriptor.CodexHome,
				Isolated:  descriptor.Isolated,
			}, nil
		},
	)
	agentBridgeURL := strings.TrimSpace(config.AgentBridgeURL)
	if agentBridgeURL == "" {
		agentBridgeURL = defaultAgentBridgeURL(config.Host, config.Port)
	}
	settings.ConfigureNativeCodex(workspaceState.Dir(), codexRelayBridgeBaseURL(agentBridgeURL)+"/api/v1/codex-relay")
	backendService.SetCodexHealthCheck(func(ctx context.Context) serviceagent.AgentBackendHealth {
		status := settings.InspectCodexRuntime(ctx)
		checks := []serviceagent.AgentBackendCheck{{Name: status.Stage, Status: status.State, Detail: status.Detail}}
		if status.Executable != "" {
			checks = append(checks, serviceagent.AgentBackendCheck{Name: "程序", Status: "ok", Detail: status.Executable + " · " + status.Version}, serviceagent.AgentBackendCheck{Name: "配置目录", Status: "ok", Detail: status.Home})
		}
		return serviceagent.AgentBackendHealth{ID: "codex", State: status.State, Summary: status.Detail, Checks: checks}
	})
	if configurableRunner, ok := runner.(interface {
		SetProcessConfigProvider(serviceacp.ProcessConfigProvider)
	}); ok {
		configurableRunner.SetProcessConfigProvider(serviceacp.ProcessConfigProviderFunc(func(ctx context.Context, request serviceacp.ProcessConfigRequest) (serviceacp.ProcessConfig, error) {
			nativeInstructions := useNativeACPInstructions(config.PromptDelivery)
			runtimeConfig := config
			runtimeConfig.DSHCommand = backendService.DSHCommand()
			if request.AgentID == "codebuddy" {
				// Nested deferred MCP calls in CLI 2.179.1 reject an allow-once decision.
				return serviceacp.ProcessConfig{Env: codeBuddyProcessEnv()}, nil
			}
			if request.AgentID == "dsh" {
				// The DSH adapter has no native instruction channel, so the system
				// prompt always travels inline with the user prompt.
				return serviceacp.ProcessConfig{
					Env:                        dshProcessEnv(runtimeConfig),
					NativeInstructionsInjected: false,
				}, nil
			}
			if request.AgentID != "opencode" {
				return serviceacp.ProcessConfig{}, nil
			}
			var openCodeConfig servicesettings.OpenCodeRuntimeConfig
			var err error
			if nativeInstructions {
				openCodeConfig, err = settings.PrepareOpenCodeRuntimeConfigForModelAndInstructions(
					ctx,
					request.WorkspaceDir,
					request.PreferredModel,
					request.FixedInstructions,
				)
			} else {
				openCodeConfig, err = settings.PrepareOpenCodeRuntimeConfigForModel(ctx, request.WorkspaceDir, request.PreferredModel)
			}
			if err != nil {
				return serviceacp.ProcessConfig{}, err
			}
			return serviceacp.ProcessConfig{
				ConfigDir:                  openCodeConfig.ConfigDir,
				Env:                        openCodeConfig.Env,
				ProfileCount:               openCodeConfig.ProfileCount,
				DefaultProfileID:           openCodeConfig.DefaultProfileID,
				RestrictModelValues:        openCodeConfig.RestrictModelValues,
				AllowedModelValues:         openCodeConfig.AllowedModelValues,
				AllowedModelProviders:      openCodeConfig.AllowedModelProviders,
				NativeInstructionsInjected: nativeInstructions,
			}, nil
		}))
	}
	generationPreferences := servicegeneration.NewGenerationPreferenceServiceFromRepository(settingsRepos.GenerationPreferences, settingsReposErr)
	generationNotifications := servicegeneration.NewGenerationNotificationServiceFromRepository(workspaceRepos.GenerationNotifications, workspaceReposErr, randomID)
	generationTasks := servicegeneration.NewGenerationTaskServiceFromRepository(workspaceRepos.GenerationTasks, workspaceReposErr, randomID, servicegeneration.GenerationTaskPaths{
		WorkspaceRoot: workspaceState.Dir(),
		MediaDir:      mediaDir,
	})
	settings.SetCustomProviderTaskUsageChecker(func(ctx context.Context, providerID string) (int, error) {
		return generationTasks.CountActiveByProvider(providerID)
	})
	mediaAssets := servicemedia.NewMediaAssetsFromRepository(workspaceRepos.MediaAssets, mediaDir, workspaceState.Dir(), workspaceRepos.Workspace, workspaceReposErr)
	mediaAssets.SetMediaToolPaths(config.FFmpegPath, config.FFmpegBinDir)
	upscaleService := serviceupscale.NewService(serviceupscale.Config{
		Enabled:        config.Upscale.Enabled,
		BaseURL:        config.Upscale.BaseURL,
		Provider:       config.Upscale.Provider,
		VideoModel:     config.Upscale.VideoModel,
		ImageModel:     config.Upscale.ImageModel,
		Dtype:          config.Upscale.Dtype,
		Scale:          config.Upscale.Scale,
		LocalRange:     config.Upscale.LocalRange,
		RequestTimeout: config.Upscale.RequestTimeout,
		JobTimeout:     config.Upscale.JobTimeout,
	}, workspaceRepos.UpscaleJobs, mediaAssets, func() string { return mustRandomID("upscale") })
	browserData := servicebrowser.NewService(settingsRepos.AppSettings)
	browserData.SetAssetImporter(browserAssetImporter{media: mediaAssets})
	previewStreamer := servicemedia.NewFFmpegPreviewStreamer(config.FFmpegPath, config.FFmpegBinDir)
	episodeRenderer := servicemedia.NewEpisodeTimelineRenderer(config.FFmpegPath, config.FFmpegBinDir)
	episodeExport := serviceepisodeexport.NewService(mediaAssets, episodeRenderer)
	jianyingDraft := servicejianyingdraft.NewService(
		workspaceState,
		mediaAssets,
		settings,
		draftlib.FFProbeReader{BinDir: config.FFmpegBinDir},
	)
	generationService := servicegeneration.NewGenerationService(settings, generationTasks, mediaAssets, generationPreferences)
	generationService.SetGenerationBatches(workspaceRepos.GenerationBatches)
	generationService.SetPromptOptimizations(workspaceRepos.PromptOptimizations)
	generationPresetService := servicegeneration.NewGenerationPresetServiceFromRepository(settingsRepos.GenerationPresets, settingsReposErr)
	generationService.SetCodexTextBackend(
		servicetextcompletion.NewResolvedCodexBackend(workspaceState.Dir(), func(ctx context.Context) (codexapp.Client, error) {
			runtime, err := settings.ResolveCodexRuntime(ctx)
			if err != nil {
				return nil, err
			}
			return codexapp.StartWithOptions(ctx, runtime.Launch)
		}),
		func(ctx context.Context, _ servicetextcompletion.Request) bool {
			return settings.InspectCodexRuntime(ctx).State == "ok"
		},
	)
	generationService.SetCodexTextCatalog(func(ctx context.Context) ([]servicetextcompletion.ModelChoice, error) {
		inspector := servicecodex.NewRunner(settings.ResolveCodexRuntime, nil, nil)
		config, err := inspector.InspectSessionConfig(ctx, "", workspaceState.Dir())
		if err != nil {
			return nil, err
		}
		choices := []servicetextcompletion.ModelChoice{}
		if config.Model != nil {
			for _, option := range config.Model.Options {
				choices = append(choices, servicetextcompletion.ModelChoice{ID: option.Value, Name: option.Name})
			}
		}
		return choices, nil
	})
	// Local menus and execution are registered together; probing never changes
	// the user's active chat backend and never submits a billable model prompt.
	for _, descriptor := range backendService.ListBackends().Backends {
		id := servicetextcompletion.ExecutorType(descriptor.ID)
		if !servicetextcompletion.IsLocalExecutor(id) || id == servicetextcompletion.ExecutorCodex {
			continue
		}
		localRuntime := &serviceacp.TextRuntime{
			Command: func() (string, []string, error) { return backendService.Runtime(descriptor.ID) },
			Env: func() map[string]string {
				if id == servicetextcompletion.ExecutorCodeBuddy {
					return codeBuddyProcessEnv()
				}
				runtimeConfig := config
				runtimeConfig.DSHCommand = backendService.DSHCommand()
				return dshProcessEnv(runtimeConfig)
			},
		}
		var backend servicetextcompletion.Backend = servicetextcompletion.NewACPBackend(id, localRuntime)
		if id == servicetextcompletion.ExecutorDSH {
			backend = servicetextcompletion.BackendFunc(func(ctx context.Context, request servicetextcompletion.Request) (servicetextcompletion.Result, error) {
				// A new runner rereads the user's current Harness profile each turn.
				runner := &servicedshacp.CLIRunner{CommandProvider: backendService.DSHCommand, Profile: config.DSHProfile, Home: config.DSHHome}
				return servicetextcompletion.NewDSHBackend(runner, workspaceState.Dir()).Complete(ctx, request)
			})
		}
		generationService.SetLocalTextBackend(id, descriptor.Name, backend,
			func(ctx context.Context, _ servicetextcompletion.Request) bool {
				return backendService.Health(ctx, descriptor.ID).State == "ok"
			},
			func(ctx context.Context) ([]servicetextcompletion.ModelChoice, error) {
				runtimeConfig, err := localRuntime.Inspect(ctx)
				if err != nil {
					return nil, err
				}
				choices := []servicetextcompletion.ModelChoice{}
				if runtimeConfig.Model != nil {
					for _, option := range runtimeConfig.Model.Options {
						name := option.Name
						if provider, _, grouped := strings.Cut(option.Value, "/"); grouped {
							name += " · " + provider
						}
						choices = append(choices, servicetextcompletion.ModelChoice{ID: option.Value, Name: name})
					}
				}
				return choices, nil
			},
		)
	}

	generationService.SetJimengCLIPaths(config.JimengBinPath, config.JimengBinDir)
	generationService.SetLibTVCLIConfig(config.LibTVBinPath, config.LibTVBinDir, config.LibTVProjectID)
	generationService.SetPippitCLIPaths(config.PippitBinPath, config.PippitBinDir)
	generationService.SetMediagoBaseURL(config.MediagoBaseURL)
	generationService.SetGenerationNotifications(generationNotifications)
	generationService.SetDocumentResolver(workspaceState.StateService().Documents)
	workspaceState.StateService().Documents.SetProjectStyleReferenceValidator(mediaAssets.SnapshotProjectStyleReference)
	workspaceState.StateService().Documents.SetProjectStyleReferenceRestorer(mediaAssets.RestoreProjectStyleReference)
	mediaAssets.SetDocumentAssetReferenceSource(workspaceState.StateService().Documents)
	workspaceState.StateService().Documents.SetGeneratedAssetCounter(generationTasks)
	promptTemplates := serviceprompttemplates.NewServiceFromRepository(settingsRepos.Instructions, settingsRepos.InstructionVersions, settingsReposErr)
	serviceprompt.SetPromptTemplateStore(promptTemplates)
	promptPack := servicepromptpack.NewServiceFromRepositoryWithPackFilesDir(
		settingsRepos.Packs,
		settingsRepos.PromptLibrary,
		settingsReposErr,
		filepath.Join(filepath.Dir(settingsDBPath), "packs"),
	)
	promptPack.SetUnprotectedImportAllowed(config.AllowUnprotectedPackImport)
	var protectedPackImporterErr error
	if importerPath := strings.TrimSpace(config.ProtectedPackImporterPath); importerPath != "" {
		var importer *platformprotectedpack.Importer
		importer, protectedPackImporterErr = platformprotectedpack.New(importerPath)
		if protectedPackImporterErr == nil {
			promptPack.SetProtectedImporter(importer)
		} else {
			slog.Error(
				"protected prompt pack importer initialization failed",
				"path", importerPath,
				"error", protectedPackImporterErr,
			)
			promptPack.SetProtectedImporterUnavailable(protectedPackImporterErr)
		}
	}
	serviceskill.SetPromptPackStore(promptPack)
	skillRegistry := serviceskill.NewRegistryWithStore(promptPack)
	promptLibrary := servicepromptlibrary.NewServiceFromPromptPack(promptPack, settingsReposErr)
	generationService.SetStylePromptLibrary(promptLibrary)
	for _, extension := range config.RuntimeExtensions {
		if extension != nil && extension.ContentUseAuthorizer() != nil {
			generationService.SetContentUseAuthorizer(extension.ContentUseAuthorizer())
		}
	}
	capabilityRegistry := corecapability.Default()
	capabilityService := servicecapability.NewService(capabilityRegistry, generationService.RouteConfigured)
	billingPrices := config.BillingPrices
	if billingPrices == nil {
		billingPrices = corepricing.Default()
	}
	billingService := servicebilling.NewService(workspaceRepos.Billing, billingPrices, capabilityRegistry)
	projectAssets := serviceprojectasset.NewProjectAssetsFromRepository(workspaceRepos.ProjectAssets, mediaDir, workspaceState.Dir(), workspaceRepos.Workspace, workspaceReposErr)
	selectionService := serviceselection.NewService(workspaceRepos.Selections, workspaceReposErr)
	var workflowService *serviceworkflow.Service
	if workspaceReposErr != nil {
		workflowService = serviceworkflow.NewService(nil, nil, workspaceReposErr)
	} else {
		workflowService = serviceworkflow.NewService(workspaceRepos.Workflows, workspaceRepos.WorkflowTemplates, nil)
	}

	// Keep metadata available while execution is awaiting the shared generation runtime.
	workflowExecutionService := serviceworkflow.NewExecutionService(
		workspaceRepos.Workflows,
		workspaceRepos.WorkflowOutputBindings,
		workspaceRepos.WorkflowAssets,
		workspaceRepos.WorkflowNodeTasks,
		nil,
		workspaceReposErr,
	)

	// Durable runs persist the plan and the accepted candidate per stage.
	var workflowRunService *serviceworkflow.RunService
	if workspaceReposErr != nil {
		workflowRunService = serviceworkflow.NewRunService(nil, nil, workspaceReposErr)
	} else {
		workflowRunService = serviceworkflow.NewRunService(
			workspaceRepos.Workflows,
			workspaceRepos.WorkflowRuns,
			nil,
		)
	}

	events := appevents.NewBroker(workspaceState.AppendAgentEvent)
	workspaceEvents := serviceworkspaceevent.NewBroker()
	agentSessions := appagent.NewSessionService(workspaceState)
	selectionService.SetRunDecisionGuard(agentSessions)
	if documentSelections := workspaceState.StateService().Selections; documentSelections != nil {
		documentSelections.SetRunDecisionGuard(agentSessions)
	}

	if config.agentRunner == nil {
		runner = &servicecodex.Router{Native: servicecodex.NewRunner(settings.ResolveCodexRuntime, buildPrompt, buildSessionRecap), Legacy: runner, Active: backendService.ActiveBackendID}
	}
	handler := &apiHandler{
		initErr: errors.Join(backendPathsErr,
			workspaceState.InitErr(),
			settingsReposErr,
			settingsMigrationErr,
			workspaceReposErr,
			protectedPackImporterErr,
		),
		workspaceState:    workspaceState,
		events:            events,
		workspaceEvents:   workspaceEvents,
		agentSessions:     agentSessions,
		agentRunner:       runner,
		documentRunner:    documentRunner,
		agentRunTimeout:   agentRunTimeout,
		agentBridgeURL:    agentBridgeURL,
		agentBridgeToken:  agentBridgeToken,
		settings:          settings,
		runtimeSettings:   runtimeSettings,
		browserData:       browserData,
		capability:        capabilityService,
		billing:           billingService,
		backendService:    backendService,
		generation:        generationService,
		generationPresets: generationPresetService,
		selection:         selectionService,
		workflows:         workflowService,
		workflowExecution: workflowExecutionService,
		workflowRuns:      workflowRunService,
		jianyingDraft:     jianyingDraft,
		episodeExport:     episodeExport,
		mediaAssets:       mediaAssets,
		upscale:           upscaleService,
		previewStreamer:   previewStreamer,
		projectAssets:     projectAssets,
		promptPack:        promptPack,
		promptTemplates:   promptTemplates,
		promptLibrary:     promptLibrary,
		skillRegistry:     skillRegistry,
		codexSkills:       codexSkills,
		runtimeExtensions: append([]RuntimeExtension(nil), config.RuntimeExtensions...),
		shutdownCtx:       shutdownCtx,
		shutdownCancel:    shutdownCancel,
	}
	handler.agentRuntime = serviceagent.NewAgentRuntime(
		workspaceState.StateService().Documents,
		agentSessions,
		runner,
		events.Publish,
		serviceagent.AgentRuntimeConfig{
			WorkspaceDir:          workspaceState.Dir(),
			RunTimeout:            agentRunTimeout,
			BridgeURL:             agentBridgeURL,
			BridgeToken:           agentBridgeToken,
			DocumentMCPConfigPath: config.DocumentMCPConfigPath,
			RunTerminalHandler: func(event serviceagent.AgentRunTerminalEvent) {
				var (
					count int64
					err   error
				)
				if event.Status == "cancelled" {
					count, err = selectionService.CancelPendingByRun(event.ProjectID, event.RunID)
				} else {
					count, err = selectionService.ExpirePendingByRun(event.ProjectID, event.RunID)
				}
				if err != nil {
					slog.Warn(
						"finishing pending selections for terminal agent run failed",
						"session_id", event.SessionID,
						"run_id", event.RunID,
						"project_id", event.ProjectID,
						"status", event.Status,
						"error", err,
					)
					return
				}
				if count > 0 {
					slog.Info(
						"finished pending selections for terminal agent run",
						"session_id", event.SessionID,
						"run_id", event.RunID,
						"project_id", event.ProjectID,
						"status", event.Status,
						"selection_count", count,
					)
				}
			},
			SessionTitleGenerator: func(ctx context.Context, request serviceagent.AgentSessionTitleRequest) (string, error) {
				completion := servicegeneration.TextCompletionRequest{
					Prompt: request.Prompt,
					Params: map[string]any{
						"temperature": 0,
						"maxTokens":   32,
					},
				}
				if selectedModel := strings.TrimSpace(request.Model.Value); selectedModel != "" {
					routeID, model, ok := generationService.TextRouteForAgentRuntimeModel(selectedModel)
					if ok {
						completion.Executor = servicetextcompletion.ExecutorRoute
						completion.RouteID = routeID
						completion.Model = model
					} else {
						completion.Executor = servicetextcompletion.ExecutorCodex
						completion.Model = selectedModel
					}
				}
				return generationService.CompleteText(ctx, completion)
			},
		},
	)

	// 跨项目待确认汇总。数据库没打开时不能把 nil 仓库装进接口——那会让
	// 接口非 nil 而在调用时空指针解引用，所以先判错再赋接口值。
	var (
		attentionSelections serviceattention.SelectionSource
		attentionApprovals  serviceattention.ApprovalSource
		attentionProjects   serviceattention.ProjectSource
		attentionSessions   serviceattention.SessionSource
	)
	if workspaceReposErr == nil {
		attentionSelections = workspaceRepos.Selections
		attentionApprovals = workspaceRepos.Approvals
		attentionProjects = workspaceRepos.Workspace
		attentionSessions = workspaceRepos.AgentSessions
	}
	handler.attention = serviceattention.NewService(
		attentionSelections,
		attentionApprovals,
		attentionProjects,
		handler.agentRuntime,
		attentionSessions,
	)
	return handler
}

func useNativeACPInstructions(delivery string) bool {
	return !strings.EqualFold(strings.TrimSpace(delivery), "inline")
}

// dshProcessEnv maps the dsh config section onto the adapter's environment.
// The names are MEDIAGO_DSH_* rather than DSH_* so the child never inherits a
// parent harness profile by accident.
func dshProcessEnv(config Config) map[string]string {
	env := map[string]string{}
	if value := strings.TrimSpace(config.DSHCommand); value != "" {
		env["MEDIAGO_DSH_CLI"] = value
	}
	if value := strings.TrimSpace(config.DSHProfile); value != "" {
		env["MEDIAGO_DSH_PROFILE"] = value
	}
	if value := strings.TrimSpace(config.DSHHome); value != "" {
		env["MEDIAGO_DSH_HOME"] = value
	}
	return env
}

func defaultAgentBridgeURL(host string, port int) string {
	host = strings.TrimSpace(host)
	if host == "" || host == "0.0.0.0" || host == "::" || host == "[::]" {
		host = "127.0.0.1"
	}
	if port <= 0 {
		port = 8080
	}
	return "http://" + net.JoinHostPort(host, strconv.Itoa(port))
}

func codexRelayBridgeBaseURL(agentBridgeURL string) string {
	agentBridgeURL = strings.TrimRight(strings.TrimSpace(agentBridgeURL), "/")
	parsed, err := url.Parse(agentBridgeURL)
	if err != nil || parsed.Scheme == "" || parsed.Host == "" {
		return agentBridgeURL
	}
	parsed.Path = ""
	parsed.RawQuery = ""
	parsed.Fragment = ""
	return strings.TrimRight(parsed.String(), "/")
}

func codeBuddyProcessEnv() map[string]string {
	return map[string]string{
		"CODEBUDDY_FORCE_LITE_WB_BUNDLE":  "0",
		"CODEBUDDY_FORCE_HEADLESS_BUNDLE": "0",
		"CODEBUDDY_DOCUMENT_IPC_ADDRESS":  "",
		"CODEBUDDY_DEFER_TOOL_LOADING":    "0",
	}
}
