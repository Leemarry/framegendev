package repository

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/testutil"
	"gorm.io/gorm"
)

type legacyPromptOptimization struct {
	ID                string `gorm:"primaryKey"`
	ProjectID         string
	DocumentID        string
	SectionID         string
	SectionTitle      string
	OriginalMarkdown  string
	OptimizedMarkdown string
	OptimizedAction   string
	PreviousSectionID string
	Origin            string
	Model             string
	RouteID           string
	ReferenceID       string
	ReferenceName     string
	CreatedAt         time.Time
}

func (legacyPromptOptimization) TableName() string { return "generation_prompt_optimizations" }

func TestPromptOptimizationLegacyHistoryMigration(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "legacy.sqlite")), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	testutil.CloseDB(t, db)
	if err := db.AutoMigrate(&legacyPromptOptimization{}); err != nil {
		t.Fatal(err)
	}
	old := legacyPromptOptimization{ID: "old", ProjectID: "project-a", DocumentID: "doc-a", SectionID: "section-a", OriginalMarkdown: "## 镜01\n动作：原文\n@[角色](mention://asset)", OptimizedMarkdown: "## 镜01\n动作：优化内容\n@[角色](mention://asset)", CreatedAt: time.Now()}
	if err := db.Create(&old).Error; err != nil {
		t.Fatal(err)
	}
	if err := EnsureWorkspaceSchema(db); err != nil {
		t.Fatal(err)
	}
	repo := NewGenerationPromptOptimizationRepositoryFromDB(db)
	items, err := repo.ListGenerationPromptOptimizations(context.Background(), "project-a", "doc-a", "section-a", "video")
	if err != nil || len(items) != 1 || items[0].OriginalMarkdown != old.OriginalMarkdown || items[0].OptimizedMarkdown != old.OptimizedMarkdown {
		t.Fatalf("legacy history = %+v, err=%v", items, err)
	}
}

func TestGenerationPromptOptimizationRepositorySnapshotLifecycle(t *testing.T) {
	db, err := OpenWorkspaceDB(filepath.Join(t.TempDir(), "workspace.sqlite"))
	testutil.CloseDB(t, db)
	if err != nil {
		t.Fatalf("OpenWorkspaceDB() error = %v", err)
	}
	repo := NewGenerationPromptOptimizationRepositoryFromDB(db)
	ctx := context.Background()

	older := domain.GenerationPromptOptimizationModel{
		ID:                "generation-older",
		ProjectID:         "project-a",
		DocumentID:        "doc-a",
		SectionID:         "section-1",
		SectionTitle:      "镜01 4s｜雨",
		OriginalMarkdown:  "## 镜01 4s｜雨\n时长：4秒\n动作：原动作",
		OptimizedMarkdown: "## 镜01 4s｜雨\n时长：4秒\n动作：旧优化动作",
		OptimizedAction:   "旧优化动作",
		Origin:            "panel",
		CreatedAt:         domain.TimeFromString("2026-10-31T10:00:00Z"),
	}
	if err := repo.CreateGenerationPromptOptimization(ctx, older); err != nil {
		t.Fatalf("CreateGenerationPromptOptimization(older) error = %v", err)
	}

	newer := older
	newer.ID = "generation-newer"
	newer.OptimizedMarkdown = "## 镜01 4s｜雨\n时长：4秒\n动作：新优化动作"
	newer.OptimizedAction = "新优化动作"
	newer.Origin = "optimize_and_generate"
	newer.CreatedAt = domain.TimeFromString("2026-10-31T10:05:00Z")
	if err := repo.CreateGenerationPromptOptimization(ctx, newer); err != nil {
		t.Fatalf("CreateGenerationPromptOptimization(newer) error = %v", err)
	}
	other := older
	other.ID = "generation-other"
	other.SectionID = "section-2"
	if err := repo.CreateGenerationPromptOptimization(ctx, other); err != nil {
		t.Fatal(err)
	}
	history, err := repo.ListGenerationPromptOptimizations(ctx, "project-a", "doc-a", "section-1", "video")
	if err != nil || len(history) != 2 || history[0].ID != newer.ID || history[1].ID != older.ID {
		t.Fatalf("history = %+v, err=%v; want this section's snapshots newest first", history, err)
	}
	if _, err := repo.ListGenerationPromptOptimizations(ctx, "", "doc-a", "section-1", "video"); err == nil {
		t.Fatal("missing project should not return unscoped history")
	}

	latest, err := repo.LatestGenerationPromptOptimization(ctx, "project-a", "doc-a", "section-1")
	if err != nil {
		t.Fatalf("LatestGenerationPromptOptimization() error = %v", err)
	}
	if latest.ID != newer.ID || latest.OptimizedAction != "新优化动作" || latest.OriginalMarkdown != older.OriginalMarkdown {
		t.Fatalf("latest = %+v, want newest snapshot", latest)
	}

	// Re-finalizing the same optimization task is idempotent and must not
	// overwrite the pair a later shot may already depend on.
	duplicate := older
	duplicate.OptimizedAction = "重试动作"
	duplicate.OptimizedMarkdown = "## 镜01 4s｜雨\n时长：4秒\n动作：重试动作"
	if err := repo.CreateGenerationPromptOptimization(ctx, duplicate); err != nil {
		t.Fatalf("CreateGenerationPromptOptimization(duplicate) error = %v", err)
	}
	again, err := repo.LatestGenerationPromptOptimization(ctx, "project-a", "doc-a", "section-1")
	if err != nil {
		t.Fatalf("LatestGenerationPromptOptimization(again) error = %v", err)
	}
	if again.ID != newer.ID || again.OptimizedAction != "新优化动作" {
		t.Fatalf("latest after duplicate = %+v, want unchanged newest snapshot", again)
	}

	if _, err := repo.LatestGenerationPromptOptimization(ctx, "project-a", "doc-a", "section-missing"); !errors.Is(err, ErrRecordNotFound) {
		t.Fatalf("missing section error = %v, want ErrRecordNotFound", err)
	}
	if _, err := repo.LatestGenerationPromptOptimization(ctx, "project-b", "doc-a", "section-1"); !errors.Is(err, ErrRecordNotFound) {
		t.Fatalf("cross-project error = %v, want ErrRecordNotFound", err)
	}
	if _, err := repo.LatestGenerationPromptOptimization(ctx, "", "doc-a", "section-1"); !errors.Is(err, ErrRecordNotFound) {
		t.Fatalf("empty project error = %v, want ErrRecordNotFound", err)
	}
}
