package repository

import (
	"fmt"

	"gorm.io/gorm"
)

// WorkspaceRepositories groups repositories backed by the workspace database.
type WorkspaceRepositories struct {
	DB                      *gorm.DB
	Workspace               *WorkspaceRepository
	EditStreams             *DocumentEditStreamRepository
	AgentSessions           *AgentSessionRepository
	AgentExecution          *AgentExecutionRepository
	AgentWorkflowUoW        *AgentWorkflowUnitOfWork
	Approvals               *DocumentToolApprovalRepository
	Selections              *AgentSelectionRepository
	DocumentSections        *DocumentSectionRepository
	Billing                 *BillingRepository
	GenerationNotifications *GenerationNotificationRepository
	GenerationTasks         *GenerationTaskRepository
	GenerationBatches       *GenerationBatchRepository
	PromptOptimizations     *GenerationPromptOptimizationRepository
	UpscaleJobs             *UpscaleJobRepository
	MediaAssets             *MediaAssetRepository
	ProjectAssets           *ProjectAssetRepository
	Workflows               *WorkflowRepository
	WorkflowTemplates       *WorkflowTemplateRepository
	WorkflowOutputBindings  *WorkflowOutputBindingRepository
	WorkflowAssets          *WorkflowAssetRepository
	WorkflowNodeTasks       *WorkflowNodeTaskRepository
	WorkflowRuns            *WorkflowRunRepository
}

// OpenWorkspaceRepositories opens the workspace DB, runs the workspace
// migration owner, and builds all repositories backed by that DB.
func OpenWorkspaceRepositories(dbPath string) (WorkspaceRepositories, error) {
	db, err := OpenWorkspaceDB(dbPath)
	if err != nil {
		return WorkspaceRepositories{}, err
	}
	return WorkspaceRepositories{
		DB:                      db,
		Workspace:               NewWorkspaceRepository(db),
		EditStreams:             NewDocumentEditStreamRepository(db),
		AgentSessions:           NewAgentSessionRepository(db),
		AgentExecution:          NewAgentExecutionRepository(db),
		AgentWorkflowUoW:        NewAgentWorkflowUnitOfWork(db),
		Approvals:               NewDocumentToolApprovalRepository(db),
		Selections:              NewAgentSelectionRepository(db),
		DocumentSections:        NewDocumentSectionRepositoryFromDB(db),
		Billing:                 NewBillingRepositoryFromDB(db),
		GenerationNotifications: NewGenerationNotificationRepositoryFromDB(db),
		GenerationTasks:         NewGenerationTaskRepositoryFromDB(db),
		GenerationBatches:       NewGenerationBatchRepositoryFromDB(db),
		PromptOptimizations:     NewGenerationPromptOptimizationRepositoryFromDB(db),
		UpscaleJobs:             NewUpscaleJobRepositoryFromDB(db),
		MediaAssets:             NewMediaAssetRepositoryFromDB(db),
		ProjectAssets:           NewProjectAssetRepositoryFromDB(db),
		Workflows:               NewWorkflowRepository(db),
		WorkflowTemplates:       NewWorkflowTemplateRepository(db),
		WorkflowOutputBindings:  NewWorkflowOutputBindingRepository(db),
		WorkflowAssets:          NewWorkflowAssetRepository(db),
		WorkflowNodeTasks:       NewWorkflowNodeTaskRepository(db),
		WorkflowRuns:            NewWorkflowRunRepository(db),
	}, nil
}

// SettingsRepositories groups repositories backed by the settings database.
type SettingsRepositories struct {
	DB                    *gorm.DB
	APIKeys               *APIKeyStore
	AgentModelProfiles    *AgentModelProfileRepository
	AppSettings           *AppSettingRepository
	GenerationPreferences *GenerationPreferenceRepository
	GenerationPresets     *GenerationPresetRepository
	Instructions          *InstructionTemplateRepository
	InstructionVersions   *InstructionTemplateVersionRepository
	Packs                 *PackRepository
	PromptLibrary         *PromptLibraryRepository
}

// EnsureSettingsRepositorySchemas migrates all tables stored in the settings
// database. This is the central owner for settings-backed repository schemas.
func EnsureSettingsRepositorySchemas(db *gorm.DB) error {
	if err := EnsureSettingsSchema(db); err != nil {
		return err
	}
	return nil
}

// OpenSettingsRepositories opens the settings DB, runs all settings-backed
// migrations once, and builds repositories sharing that DB connection.
func OpenSettingsRepositories(dbPath string) (SettingsRepositories, error) {
	db, err := OpenGormSQLite(dbPath)
	if err != nil {
		wrapped := fmt.Errorf("opening settings database: %w", err)
		return SettingsRepositories{APIKeys: NewAPIKeyStoreFromDB(nil, wrapped)}, wrapped
	}
	if err := ensureSettingsRepositorySchemasForPath(dbPath, db); err != nil {
		wrapped := fmt.Errorf("ensuring settings repository schemas: %w", err)
		return SettingsRepositories{DB: db, APIKeys: NewAPIKeyStoreFromDB(db, wrapped)}, wrapped
	}
	return SettingsRepositories{
		DB:                    db,
		APIKeys:               NewAPIKeyStoreFromDB(db, nil),
		AgentModelProfiles:    NewAgentModelProfileRepositoryFromDB(db),
		AppSettings:           NewAppSettingRepositoryFromDB(db),
		GenerationPreferences: NewGenerationPreferenceRepositoryFromDB(db),
		GenerationPresets:     NewGenerationPresetRepositoryFromDB(db),
		Instructions:          NewInstructionTemplateRepositoryFromDB(db),
		InstructionVersions:   NewInstructionTemplateVersionRepositoryFromDB(db),
		Packs:                 NewPackRepositoryFromDB(db),
		PromptLibrary:         NewPromptLibraryRepositoryFromDB(db),
	}, nil
}
