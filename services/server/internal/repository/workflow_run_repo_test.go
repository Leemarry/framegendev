package repository

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/testutil"
)

func TestWorkflowRunRepositoryLifecycle(t *testing.T) {
	db, err := OpenWorkspaceDB(filepath.Join(t.TempDir(), "workspace.db"))
	if db != nil {
		testutil.CloseDB(t, db)
	}
	if err != nil {
		t.Fatalf("OpenWorkspaceDB() error = %v", err)
	}

	project := domain.WorkspaceProjectModel{
		ID:          "proj-run",
		Name:        "Project",
		Category:    "agent",
		Status:      "active",
		RelativeDir: "proj-run",
	}
	if err := db.Create(&project).Error; err != nil {
		t.Fatalf("creating project: %v", err)
	}
	ctx := context.Background()
	workflows := NewWorkflowRepository(db)
	if _, err := workflows.Create(ctx, &domain.Workflow{
		ID:            "wf-run",
		ProjectID:     "proj-run",
		DocumentID:    "doc-1",
		ShotName:      "shot-001",
		Name:          "方案1",
		SchemaVersion: domain.WorkflowSchemaVersion4,
		GraphData:     repositoryGraphWithNode("node-1"),
	}); err != nil {
		t.Fatalf("creating workflow: %v", err)
	}

	repo := NewWorkflowRunRepository(db)
	started := time.Now().UTC().Truncate(time.Millisecond)
	created, err := repo.CreateRun(ctx, domain.WorkflowRun{
		ID:          "run-1",
		WorkflowID:  "wf-run",
		ProjectID:   "proj-run",
		DocumentID:  "doc-1",
		Status:      domain.WorkflowRunStatusRunning,
		TriggerMode: "manual",
		GraphHash:   "hash-1",
		StartedAt:   &started,
		Stages: []domain.WorkflowStageRun{
			{NodeID: "node-1", Label: "分镜 1", Index: 0, Status: domain.WorkflowStageStatusRunning, Attempt: 1, StartedAt: &started},
			{NodeID: "node-2", Label: "分镜 2", Index: 1, Status: domain.WorkflowStageStatusQueued},
		},
	})
	if err != nil {
		t.Fatalf("CreateRun() error = %v", err)
	}
	if created.ID != "run-1" || len(created.Stages) != 2 {
		t.Fatalf("CreateRun() = %+v, want run with two stages", created)
	}
	for _, stage := range created.Stages {
		if stage.ID == "" || stage.RunID != "run-1" {
			t.Fatalf("stage = %+v, want assigned id and run id", stage)
		}
	}

	loaded, err := repo.GetRun(ctx, "run-1")
	if err != nil {
		t.Fatalf("GetRun() error = %v", err)
	}
	if len(loaded.Stages) != 2 || loaded.Stages[0].NodeID != "node-1" || loaded.Stages[1].NodeID != "node-2" {
		t.Fatalf("GetRun() stages = %+v, want ordered node-1 then node-2", loaded.Stages)
	}

	open, err := repo.LatestOpenRun(ctx, "wf-run")
	if err != nil || open.ID != "run-1" {
		t.Fatalf("LatestOpenRun() = %+v, %v, want run-1", open, err)
	}

	stage := loaded.Stages[1]
	stage.Status = domain.WorkflowStageStatusAwaiting
	stage.CandidateCount = 3
	updated, err := repo.UpdateStage(ctx, stage)
	if err != nil {
		t.Fatalf("UpdateStage() error = %v", err)
	}
	if updated.Status != domain.WorkflowStageStatusAwaiting || updated.CandidateCount != 3 {
		t.Fatalf("UpdateStage() = %+v, want awaiting with 3 candidates", updated)
	}

	slot := 2
	loaded.Status = domain.WorkflowRunStatusCompleted
	loaded.Stages[1].AcceptedSlot = &slot
	if _, err := repo.UpdateStage(ctx, loaded.Stages[1]); err != nil {
		t.Fatalf("UpdateStage(accepted) error = %v", err)
	}
	finished := time.Now().UTC()
	loaded.FinishedAt = &finished
	if err := repo.UpdateRun(ctx, loaded); err != nil {
		t.Fatalf("UpdateRun() error = %v", err)
	}
	reloaded, err := repo.GetRun(ctx, "run-1")
	if err != nil {
		t.Fatalf("GetRun(after update) error = %v", err)
	}
	if reloaded.Status != domain.WorkflowRunStatusCompleted || reloaded.FinishedAt == nil {
		t.Fatalf("GetRun() = %+v, want completed with finish time", reloaded)
	}
	if reloaded.Stages[1].AcceptedSlot == nil || *reloaded.Stages[1].AcceptedSlot != 2 {
		t.Fatalf("accepted slot = %v, want 2", reloaded.Stages[1].AcceptedSlot)
	}

	runs, err := repo.ListRunsByWorkflow(ctx, "wf-run", 10)
	if err != nil || len(runs) != 1 || len(runs[0].Stages) != 2 {
		t.Fatalf("ListRunsByWorkflow() = %d, %v, want one run with two stages", len(runs), err)
	}

	if _, err := repo.LatestOpenRun(ctx, "wf-run"); !errors.Is(err, ErrRecordNotFound) {
		t.Fatalf("LatestOpenRun(closed) error = %v, want ErrRecordNotFound", err)
	}
	if _, err := repo.GetRun(ctx, "run-missing"); !errors.Is(err, ErrRecordNotFound) {
		t.Fatalf("GetRun(missing) error = %v, want ErrRecordNotFound", err)
	}

	if err := workflows.Delete(ctx, "wf-run"); err != nil {
		t.Fatalf("deleting workflow: %v", err)
	}
	var stageCount int64
	if err := db.Model(&domain.WorkflowStageRunModel{}).Where("run_id = ?", "run-1").Count(&stageCount).Error; err != nil {
		t.Fatalf("counting stages: %v", err)
	}
	if stageCount != 0 {
		t.Fatalf("stage rows after workflow delete = %d, want 0", stageCount)
	}
}
