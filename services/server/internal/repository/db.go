// Package repository owns persistent storage access for the CLI server.
package repository

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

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

	dsn, pragmasInDSN := sqliteDSN(dbPath)
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	if err != nil {
		return nil, fmt.Errorf("opening sqlite database: %w", err)
	}
	if !pragmasInDSN {
		// Custom DSNs (file:..., :memory:) keep their own parameter list, so the
		// pragmas can only be set on the connection that runs them.
		if err := configureSQLitePragmas(db); err != nil {
			return nil, err
		}
	}
	if err := configureSQLitePool(db); err != nil {
		return nil, err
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

// SQLite pool and pragma configuration.
//
// Pragma values live in the DSN so every pooled connection gets them. Running
// them once through db.Exec only configured whichever connection served that
// statement; connections created later fell back to SQLite defaults, which meant
// no busy timeout and immediate SQLITE_BUSY under concurrent writes.
const (
	// sqliteMaxOpenConns bounds the open handles per database. Writers are
	// serialised by SQLite anyway; a handful of readers on top of WAL is enough
	// and stops the pool from opening one handle per concurrent request.
	sqliteMaxOpenConns    = 8
	sqliteMaxIdleConns    = 4
	sqliteConnMaxIdleTime = 5 * time.Minute
)

type sqlitePragma struct {
	name  string
	value string
}

var sqlitePragmas = []sqlitePragma{
	{name: "busy_timeout", value: "5000"},
	{name: "journal_mode", value: "WAL"},
	{name: "synchronous", value: "NORMAL"},
	{name: "foreign_keys", value: "ON"},
}

// sqliteDSN appends the pragmas to a plain file path. It reports whether it did:
// "file:" DSNs and in-memory databases keep their own parameter list.
func sqliteDSN(dbPath string) (string, bool) {
	path := strings.TrimSpace(dbPath)
	if _, ok := sqliteFilesystemPath(path); !ok {
		return path, false
	}
	params := make([]string, 0, len(sqlitePragmas))
	for _, pragma := range sqlitePragmas {
		params = append(params, fmt.Sprintf("_pragma=%s(%s)", pragma.name, pragma.value))
	}
	separator := "?"
	if strings.Contains(path, "?") {
		separator = "&"
	}
	return path + separator + strings.Join(params, "&"), true
}

func configureSQLitePragmas(db *gorm.DB) error {
	for _, pragma := range sqlitePragmas {
		if err := db.Exec("PRAGMA " + pragma.name + " = " + pragma.value).Error; err != nil {
			return fmt.Errorf("configuring sqlite pragma %s: %w", pragma.name, err)
		}
	}
	return nil
}

func configureSQLitePool(db *gorm.DB) error {
	sqlDB, err := db.DB()
	if err != nil {
		return fmt.Errorf("accessing sqlite connection pool: %w", err)
	}
	sqlDB.SetMaxOpenConns(sqliteMaxOpenConns)
	sqlDB.SetMaxIdleConns(sqliteMaxIdleConns)
	sqlDB.SetConnMaxIdleTime(sqliteConnMaxIdleTime)
	return nil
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
	legacyConversationTriggers, err := normalizeLegacyGenerationConversations(db)
	if err != nil {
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
	if err := restoreTableTriggers(db, legacyConversationTriggers); err != nil {
		return err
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

// legacyConversationTable is the workspace table that used to declare scope_id
// as a generated column.
const legacyConversationTable = "generation_conversations"

const legacyConversationColumns = "id, scope_kind, project_id, context, scope_id, kind, title, created_at, updated_at, owner_account_id"

// legacyConversationCreate matches the shape GORM derives from
// GenerationConversationModel: a plain scope_id column and no inline foreign
// key, because an inline clause is what breaks GORM's own table rebuild.
const legacyConversationCreate = "CREATE TABLE `generation_conversations` (" +
	"`id` text NOT NULL," +
	"`scope_kind` text NOT NULL DEFAULT 'workspace'," +
	"`project_id` text," +
	"`context` text NOT NULL DEFAULT 'studio'," +
	"`scope_id` text NOT NULL DEFAULT 'studio'," +
	"`kind` text NOT NULL," +
	"`title` text NOT NULL," +
	"`created_at` datetime NOT NULL," +
	"`updated_at` datetime NOT NULL," +
	"`owner_account_id` text NOT NULL DEFAULT ''," +
	"PRIMARY KEY (`id`)," +
	"CHECK ((scope_kind = 'workspace' AND project_id IS NULL AND length(trim(context)) > 0) OR " +
	"(scope_kind = 'project' AND project_id IS NOT NULL AND length(trim(project_id)) > 0 AND context = 'studio')))"

// normalizeLegacyGenerationConversations rebuilds the conversation table when it
// still stores scope_id as a GENERATED column.
//
// GORM changes a SQLite table by parsing its DDL and copying rows through a
// temporary table. The legacy DDL ends with an inline FOREIGN KEY clause, which
// that parser reads as a column named "FOREIGN"; the copy then fails with
// "table generation_conversations__temp has no column named FOREIGN" and the
// whole workspace database stays unopened, leaving the server at 503 forever.
//
// The table is rebuilt here instead: rows are preserved, scope_id is materialised
// with the expression the generated column used, and the ownership triggers
// guarding the table are handed back to the caller. They must be restored after
// AutoMigrate, because AutoMigrate rebuilds the table again and drops them.
func normalizeLegacyGenerationConversations(db *gorm.DB) ([]tableTrigger, error) {
	if !db.Migrator().HasTable(legacyConversationTable) {
		return nil, nil
	}
	var ddl string
	row := db.Raw("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", legacyConversationTable).Row()
	if err := row.Scan(&ddl); err != nil {
		return nil, fmt.Errorf("reading %s schema: %w", legacyConversationTable, err)
	}
	if !strings.Contains(strings.ToUpper(ddl), "GENERATED ALWAYS") {
		return nil, nil
	}

	present, err := tableColumnSet(db, legacyConversationTable)
	if err != nil {
		return nil, err
	}
	for _, required := range []string{"id", "scope_kind", "project_id", "context", "kind", "title", "created_at", "updated_at"} {
		if !present[required] {
			// Unrecognised shape: leave the table untouched rather than drop data.
			return nil, nil
		}
	}

	triggers, err := tableTriggers(db, legacyConversationTable)
	if err != nil {
		return nil, err
	}

	err = db.Connection(func(conn *gorm.DB) (err error) {
		if err = conn.Exec("PRAGMA foreign_keys = OFF").Error; err != nil {
			return fmt.Errorf("suspending foreign keys for %s rebuild: %w", legacyConversationTable, err)
		}
		defer func() { err = errors.Join(err, conn.Exec("PRAGMA foreign_keys = ON").Error) }()

		rebuild := func(tx *gorm.DB) error {
			for _, trigger := range triggers {
				if dropErr := tx.Exec("DROP TRIGGER IF EXISTS `" + trigger.name + "`").Error; dropErr != nil {
					return fmt.Errorf("dropping trigger %s: %w", trigger.name, dropErr)
				}
			}
			if execErr := tx.Exec("DROP TABLE IF EXISTS `generation_conversations_legacy`").Error; execErr != nil {
				return fmt.Errorf("clearing legacy %s backup: %w", legacyConversationTable, execErr)
			}
			if execErr := tx.Exec("ALTER TABLE `" + legacyConversationTable + "` RENAME TO `generation_conversations_legacy`").Error; execErr != nil {
				return fmt.Errorf("renaming legacy %s: %w", legacyConversationTable, execErr)
			}
			if execErr := tx.Exec(legacyConversationCreate).Error; execErr != nil {
				return fmt.Errorf("recreating %s: %w", legacyConversationTable, execErr)
			}
			if execErr := tx.Exec(conversationCopyStatement(present)).Error; execErr != nil {
				return fmt.Errorf("copying %s rows: %w", legacyConversationTable, execErr)
			}
			if execErr := tx.Exec("DROP TABLE `generation_conversations_legacy`").Error; execErr != nil {
				return fmt.Errorf("dropping legacy %s: %w", legacyConversationTable, execErr)
			}
			return nil
		}
		return conn.Transaction(rebuild)
	})
	if err != nil {
		return nil, err
	}
	return triggers, nil
}

// restoreTableTriggers recreates triggers captured before a table rebuild.
func restoreTableTriggers(db *gorm.DB, triggers []tableTrigger) error {
	for _, trigger := range triggers {
		if err := db.Exec(trigger.sql).Error; err != nil {
			return fmt.Errorf("restoring trigger %s: %w", trigger.name, err)
		}
	}
	return nil
}

// conversationCopyStatement materialises scope_id with the same expression the
// legacy generated column used, so existing scope values survive the rebuild.
func conversationCopyStatement(present map[string]bool) string {
	sources := make([]string, 0, 10)
	for _, column := range strings.Split(legacyConversationColumns, ", ") {
		switch {
		case column == "scope_id":
			sources = append(sources, "CASE WHEN scope_kind = 'project' THEN 'project-' || project_id ELSE context END")
		case present[column]:
			sources = append(sources, "`"+column+"`")
		default:
			sources = append(sources, "''")
		}
	}
	return "INSERT INTO `" + legacyConversationTable + "` (" + legacyConversationColumns + ") SELECT " + strings.Join(sources, ", ") + " FROM `generation_conversations_legacy`"
}

func tableColumnSet(db *gorm.DB, table string) (map[string]bool, error) {
	var columns []struct{ Name string }
	if err := db.Raw("PRAGMA table_info(`" + table + "`)").Scan(&columns).Error; err != nil {
		return nil, fmt.Errorf("reading columns of %s: %w", table, err)
	}
	present := make(map[string]bool, len(columns))
	for _, column := range columns {
		present[strings.ToLower(strings.TrimSpace(column.Name))] = true
	}
	return present, nil
}

// tableTrigger is a SQLite trigger captured before a table rebuild.
type tableTrigger struct {
	name string
	sql  string
}

func tableTriggers(db *gorm.DB, table string) ([]tableTrigger, error) {
	var rows []struct {
		Name string
		SQL  string
	}
	if err := db.Raw("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND sql LIKE ?", "%"+table+"%").Scan(&rows).Error; err != nil {
		return nil, fmt.Errorf("reading triggers of %s: %w", table, err)
	}
	triggers := make([]tableTrigger, 0, len(rows))
	for _, row := range rows {
		triggers = append(triggers, tableTrigger{name: row.Name, sql: row.SQL})
	}
	return triggers, nil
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
