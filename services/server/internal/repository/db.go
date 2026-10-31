// Package repository owns persistent storage access for the CLI server.
package repository

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/glebarez/sqlite"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// ErrRecordNotFound is the repository-level not-found sentinel.
var ErrRecordNotFound = gorm.ErrRecordNotFound

var sqliteDBCache sync.Map
var sqliteSchemaMigrationMu sync.Mutex
var workspaceSchemaMigrated sync.Map
var settingsSchemaMigrated sync.Map

// OpenGormSQLite opens a SQLite database with local server pragmas.
func OpenGormSQLite(dbPath string) (*gorm.DB, error) {
	cacheKey, cacheable := sqliteCacheKey(dbPath)
	if cacheable {
		if cached, ok := sqliteDBCache.Load(cacheKey); ok {
			if err := tightenSQLiteFilePermissions(dbPath); err != nil {
				return nil, err
			}
			return cached.(*gorm.DB), nil
		}
	}

	if err := os.MkdirAll(filepath.Dir(dbPath), 0o700); err != nil {
		return nil, fmt.Errorf("creating database directory: %w", err)
	}
	if err := tightenSQLiteDirectoryPermissions(dbPath); err != nil {
		return nil, err
	}

	db, err := gorm.Open(sqlite.Open(dbPath), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	if err != nil {
		return nil, fmt.Errorf("opening sqlite database: %w", err)
	}
	if err := db.Exec("PRAGMA busy_timeout = 5000").Error; err != nil {
		return nil, fmt.Errorf("configuring sqlite busy timeout: %w", err)
	}
	if err := db.Exec("PRAGMA journal_mode = WAL").Error; err != nil {
		return nil, fmt.Errorf("configuring sqlite journal mode: %w", err)
	}
	if err := db.Exec("PRAGMA synchronous = NORMAL").Error; err != nil {
		return nil, fmt.Errorf("configuring sqlite synchronous mode: %w", err)
	}
	if err := db.Exec("PRAGMA foreign_keys = ON").Error; err != nil {
		return nil, fmt.Errorf("configuring sqlite foreign keys: %w", err)
	}
	if err := tightenSQLiteFilePermissions(dbPath); err != nil {
		return nil, err
	}

	if cacheable {
		actual, loaded := sqliteDBCache.LoadOrStore(cacheKey, db)
		if loaded {
			if sqlDB, err := db.DB(); err == nil {
				_ = sqlDB.Close()
			}
			return actual.(*gorm.DB), nil
		}
	}
	return db, nil
}

func tightenSQLiteDirectoryPermissions(dbPath string) error {
	path, ok := sqliteFilesystemPath(dbPath)
	if !ok {
		return nil
	}
	dir := filepath.Dir(path)
	if dir == "." || dir == "" {
		return nil
	}
	if err := os.Chmod(dir, 0o700); err != nil {
		return fmt.Errorf("securing database directory: %w", err)
	}
	return nil
}

func tightenSQLiteFilePermissions(dbPath string) error {
	path, ok := sqliteFilesystemPath(dbPath)
	if !ok {
		return nil
	}
	for _, candidate := range []string{path, path + "-wal", path + "-shm"} {
		if err := os.Chmod(candidate, 0o600); err != nil && !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("securing sqlite file %s: %w", filepath.Base(candidate), err)
		}
	}
	return nil
}

func sqliteFilesystemPath(dbPath string) (string, bool) {
	path := strings.TrimSpace(dbPath)
	if path == "" || strings.Contains(path, ":memory:") || strings.HasPrefix(path, "file:") {
		return "", false
	}
	return path, true
}

func sqliteCacheKey(dbPath string) (string, bool) {
	dbPath = strings.TrimSpace(dbPath)
	if dbPath == "" || strings.Contains(dbPath, ":memory:") {
		return "", false
	}
	absolute, err := filepath.Abs(dbPath)
	if err != nil {
		return dbPath, true
	}
	return absolute, true
}

// OpenWorkspaceDB opens and migrates the workspace database schema.
func OpenWorkspaceDB(dbPath string) (*gorm.DB, error) {
	db, err := OpenGormSQLite(dbPath)
	if err != nil {
		return nil, fmt.Errorf("opening workspace database: %w", err)
	}
	if err := ensureWorkspaceSchemaForPath(dbPath, db); err != nil {
		return nil, fmt.Errorf("ensuring workspace schema: %w", err)
	}
	return db, nil
}

// OpenSettingsDB opens and migrates all settings-backed repository schemas.
func OpenSettingsDB(dbPath string) (*gorm.DB, error) {
	db, err := OpenGormSQLite(dbPath)
	if err != nil {
		return nil, fmt.Errorf("opening settings database: %w", err)
	}
	if err := ensureSettingsRepositorySchemasForPath(dbPath, db); err != nil {
		return nil, fmt.Errorf("ensuring settings repository schemas: %w", err)
	}
	return db, nil
}

func ensureWorkspaceSchemaForPath(dbPath string, db *gorm.DB) error {
	return ensureSchemaOnce(dbPath, db, &workspaceSchemaMigrated, EnsureWorkspaceSchema)
}

func ensureSettingsRepositorySchemasForPath(dbPath string, db *gorm.DB) error {
	return ensureSchemaOnce(dbPath, db, &settingsSchemaMigrated, EnsureSettingsRepositorySchemas)
}

func ensureSchemaOnce(
	dbPath string,
	db *gorm.DB,
	migrated *sync.Map,
	ensure func(*gorm.DB) error,
) error {
	cacheKey, cacheable := sqliteCacheKey(dbPath)
	if !cacheable {
		return ensure(db)
	}
	if _, ok := migrated.Load(cacheKey); ok {
		return nil
	}
	sqliteSchemaMigrationMu.Lock()
	defer sqliteSchemaMigrationMu.Unlock()
	if _, ok := migrated.Load(cacheKey); ok {
		return nil
	}
	if err := ensure(db); err != nil {
		return err
	}
	migrated.Store(cacheKey, struct{}{})
	return nil
}

// EnsureWorkspaceSchema creates every project/workspace-owned table.
func EnsureWorkspaceSchema(db *gorm.DB) error {
	// The original FK rejected global sessions (project_id = ''). Replace it
	// with conditional constraints while retaining existing session data.
	if db.Migrator().HasConstraint(&domain.AgentSessionModel{}, "fk_agent_sessions_project") {
		// SQLite rebuilds the table to drop a constraint. Pin the connection and
		// suspend FK actions only during that rebuild so dependent rows survive.
		if err := db.Connection(func(conn *gorm.DB) (err error) {
			if err = conn.Exec("PRAGMA foreign_keys = OFF").Error; err != nil {
				return err
			}
			defer func() { err = errors.Join(err, conn.Exec("PRAGMA foreign_keys = ON").Error) }()
			return conn.Migrator().DropConstraint(&domain.AgentSessionModel{}, "fk_agent_sessions_project")
		}); err != nil {
			return fmt.Errorf("migrating global agent session scope: %w", err)
		}
	}
	legacySelectionOwnerColumnMissing := db.Migrator().HasTable(&domain.AgentSelectionModel{}) &&
		!db.Migrator().HasColumn(&domain.AgentSelectionModel{}, "submission_owner")
	if err := normalizeLegacyAgentSelectionOwnership(db); err != nil {
		return err
	}
	if err := db.AutoMigrate(
		&domain.WorkspaceProjectModel{},
		&domain.WorkflowModel{},
		&domain.WorkflowTemplateModel{},
		&domain.WorkflowOutputBindingModel{},
		&domain.WorkflowAssetModel{},
		&domain.WorkflowNodeTaskModel{},
		&domain.WorkflowRunModel{},
		&domain.WorkflowStageRunModel{},
		&domain.EpisodeTimelineModel{},
		&domain.DocumentOperationLogModel{},
		&domain.DocumentToolApprovalModel{},
		&domain.AgentSelectionModel{},
		&domain.DocumentEditStreamModel{},
		&domain.DocumentSectionModel{},
		&domain.AgentSessionModel{},
		&domain.AgentWorkflowModel{},
		&domain.AgentTaskModel{},
		&domain.AgentInvocationModel{},
		&domain.AgentArtifactModel{},
		&domain.AgentWorkflowEventModel{},
		&domain.AgentRootProposalModel{},
		&domain.AgentRootFinalDeliveryModel{},
		&domain.AgentWorkflowHandoffModel{},
		&domain.AgentQueuedInputModel{},
		&domain.AssetModel{},
		&domain.AssetCatalogOperationModel{},
		&domain.AssetLibraryFolderModel{},
		&domain.GenerationConversationModel{},
		&domain.GenerationBatchModel{},
		&domain.GenerationBatchItemModel{},
		&domain.GenerationTaskModel{},
		&domain.GenerationPromptOptimizationModel{},
		&domain.GenerationTaskAttemptModel{},
		&domain.GenerationTaskReferenceModel{},
		&domain.GenerationTaskAssetModel{},
		&domain.GenerationTaskDeletedSlotModel{},
		&domain.UpscaleJobModel{},
		&domain.ProjectSelectedAssetModel{},
		&domain.ProjectSectionReferenceImageModel{},
		&domain.ProjectReferenceAssetModel{},
		&domain.GenerationNotificationModel{},
	); err != nil {
		return fmt.Errorf("initializing workspace database: %w", err)
	}
	if err := ensureAgentSessionProjectConstraints(db); err != nil {
		return err
	}
	if db.Migrator().HasColumn(&domain.AgentSessionModel{}, "lifecycle") {
		if err := db.Exec(`UPDATE agent_sessions SET lifecycle = 'active' WHERE lifecycle IS NULL OR TRIM(lifecycle) = ''`).Error; err != nil {
			return fmt.Errorf("backfilling agent session lifecycle: %w", err)
		}
	}
	if legacySelectionOwnerColumnMissing {
		if err := db.Exec(`UPDATE agent_selections
			SET submission_owner = 'agent_mcp'
			WHERE kind = 'generation_plan'`).Error; err != nil {
			return fmt.Errorf("backfilling migrated legacy generation selection owners: %w", err)
		}
	}
	if err := normalizeLegacyAgentSelectionOwnership(db); err != nil {
		return err
	}
	return nil
}

func ensureAgentSessionProjectConstraints(db *gorm.DB) error {
	for _, statement := range []string{
		`CREATE TRIGGER IF NOT EXISTS agent_sessions_project_insert
		BEFORE INSERT ON agent_sessions
		WHEN NEW.project_id <> '' AND NOT EXISTS (SELECT 1 FROM projects WHERE id = NEW.project_id)
		BEGIN SELECT RAISE(ABORT, 'agent session project does not exist'); END`,
		`CREATE TRIGGER IF NOT EXISTS agent_sessions_project_update
		BEFORE UPDATE OF project_id ON agent_sessions
		WHEN NEW.project_id <> '' AND NOT EXISTS (SELECT 1 FROM projects WHERE id = NEW.project_id)
		BEGIN SELECT RAISE(ABORT, 'agent session project does not exist'); END`,
		`CREATE TRIGGER IF NOT EXISTS agent_sessions_project_delete
		AFTER DELETE ON projects
		BEGIN DELETE FROM agent_sessions WHERE project_id = OLD.id AND project_id <> ''; END`,
	} {
		if err := db.Exec(statement).Error; err != nil {
			return fmt.Errorf("ensuring agent session project constraints: %w", err)
		}
	}
	return nil
}

// normalizeLegacyAgentSelectionOwnership is intentionally safe both before and
// after AutoMigrate. The pre-pass makes nullable legacy columns compatible with
// the new NOT NULL schema; the post-pass fills columns added by this migration.
func normalizeLegacyAgentSelectionOwnership(db *gorm.DB) error {
	migrator := db.Migrator()
	if !migrator.HasTable(&domain.AgentSelectionModel{}) {
		return nil
	}
	if migrator.HasColumn(&domain.AgentSelectionModel{}, "retention_mode") {
		if err := db.Exec(`UPDATE agent_selections
			SET retention_mode = 'ephemeral'
			WHERE retention_mode IS NULL OR TRIM(retention_mode) = ''`).Error; err != nil {
			return fmt.Errorf("backfilling agent selection retention mode: %w", err)
		}
	}
	if migrator.HasColumn(&domain.AgentSelectionModel{}, "submission_owner") {
		if err := db.Exec(`UPDATE agent_selections
			SET submission_owner = CASE
				WHEN kind = 'generation_plan' THEN 'agent_mcp'
				ELSE 'none'
			END
			WHERE submission_owner IS NULL OR TRIM(submission_owner) = ''`).Error; err != nil {
			return fmt.Errorf("backfilling agent selection submission owner: %w", err)
		}
	}
	return nil
}

// EnsureSettingsSchema creates every global settings table.
func EnsureSettingsSchema(db *gorm.DB) error {
	if err := db.AutoMigrate(
		&domain.APIKeyModel{},
		&domain.AgentModelProfileModel{},
		&domain.PackModel{},
		&domain.PackEntryModel{},
		&domain.PackCategoryModel{},
		&domain.InstructionTemplateModel{},
		&domain.InstructionTemplateVersionModel{},
		&domain.PromptCategoryModel{},
		&domain.PromptLibraryEntryModel{},
		&domain.GenerationPreferenceModel{},
		&domain.GenerationPresetModel{},
		&domain.AppSettingModel{},
	); err != nil {
		return fmt.Errorf("initializing settings database: %w", err)
	}
	return nil
}

// IsRecordNotFound reports whether err is the repository not-found sentinel.
func IsRecordNotFound(err error) bool {
	return errors.Is(err, ErrRecordNotFound)
}
