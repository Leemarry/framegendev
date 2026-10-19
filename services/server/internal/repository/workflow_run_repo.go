package repository

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"gorm.io/gorm"
)

// WorkflowRunRepository persists durable workflow runs and their stages.
type WorkflowRunRepository struct {
	db *gorm.DB
}

// NewWorkflowRunRepository returns a workflow run repository.
func NewWorkflowRunRepository(db *gorm.DB) *WorkflowRunRepository {
	return &WorkflowRunRepository{db: db}
}

// CreateRun stores a run and all of its stages in one transaction.
func (repo *WorkflowRunRepository) CreateRun(ctx context.Context, run domain.WorkflowRun) (domain.WorkflowRun, error) {
	if run.ID == "" {
		run.ID = uuid.NewString()
	}
	for index := range run.Stages {
		if run.Stages[index].ID == "" {
			run.Stages[index].ID = uuid.NewString()
		}
		run.Stages[index].RunID = run.ID
	}
	err := repo.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		model := toWorkflowRunModel(run)
		if err := tx.Create(&model).Error; err != nil {
			return fmt.Errorf("creating workflow run: %w", err)
		}
		for index := range run.Stages {
			stageModel := toWorkflowStageRunModel(run.Stages[index])
			if err := tx.Create(&stageModel).Error; err != nil {
				return fmt.Errorf("creating workflow stage run: %w", err)
			}
		}
		return nil
	})
	if err != nil {
		return domain.WorkflowRun{}, err
	}
	return run, nil
}

// GetRun loads one run with its stages ordered by stage index.
func (repo *WorkflowRunRepository) GetRun(ctx context.Context, runID string) (domain.WorkflowRun, error) {
	var model domain.WorkflowRunModel
	if err := repo.db.WithContext(ctx).Where("id = ?", runID).First(&model).Error; err != nil {
		if IsRecordNotFound(err) {
			return domain.WorkflowRun{}, ErrRecordNotFound
		}
		return domain.WorkflowRun{}, fmt.Errorf("getting workflow run: %w", err)
	}
	stages, err := repo.listStages(ctx, runID)
	if err != nil {
		return domain.WorkflowRun{}, err
	}
	run := toWorkflowRun(model)
	run.Stages = stages
	return run, nil
}

// ListRunsByWorkflow returns the newest runs of one workflow.
func (repo *WorkflowRunRepository) ListRunsByWorkflow(ctx context.Context, workflowID string, limit int) ([]domain.WorkflowRun, error) {
	if limit <= 0 {
		limit = 20
	}
	var models []domain.WorkflowRunModel
	err := repo.db.WithContext(ctx).
		Where("workflow_id = ?", workflowID).
		Order("created_at DESC").
		Limit(limit).
		Find(&models).Error
	if err != nil {
		return nil, fmt.Errorf("listing workflow runs: %w", err)
	}
	runs := make([]domain.WorkflowRun, 0, len(models))
	for _, model := range models {
		stages, stageErr := repo.listStages(ctx, model.ID)
		if stageErr != nil {
			return nil, stageErr
		}
		run := toWorkflowRun(model)
		run.Stages = stages
		runs = append(runs, run)
	}
	return runs, nil
}

// LatestOpenRun returns the most recent run that is still queued, running, or awaiting.
func (repo *WorkflowRunRepository) LatestOpenRun(ctx context.Context, workflowID string) (domain.WorkflowRun, error) {
	var model domain.WorkflowRunModel
	err := repo.db.WithContext(ctx).
		Where("workflow_id = ? AND status IN ?", workflowID, []string{
			domain.WorkflowRunStatusQueued,
			domain.WorkflowRunStatusRunning,
			domain.WorkflowRunStatusAwaiting,
		}).
		Order("created_at DESC").
		First(&model).Error
	if err != nil {
		if IsRecordNotFound(err) {
			return domain.WorkflowRun{}, ErrRecordNotFound
		}
		return domain.WorkflowRun{}, fmt.Errorf("getting latest open workflow run: %w", err)
	}
	stages, err := repo.listStages(ctx, model.ID)
	if err != nil {
		return domain.WorkflowRun{}, err
	}
	run := toWorkflowRun(model)
	run.Stages = stages
	return run, nil
}

// UpdateRun writes the mutable run fields.
func (repo *WorkflowRunRepository) UpdateRun(ctx context.Context, run domain.WorkflowRun) error {
	result := repo.db.WithContext(ctx).
		Model(&domain.WorkflowRunModel{}).
		Where("id = ?", run.ID).
		Updates(map[string]any{
			"status":      run.Status,
			"error":       run.Error,
			"started_at":  run.StartedAt,
			"finished_at": run.FinishedAt,
		})
	if result.Error != nil {
		return fmt.Errorf("updating workflow run: %w", result.Error)
	}
	if result.RowsAffected == 0 {
		return ErrRecordNotFound
	}
	return nil
}

// UpdateStage writes the mutable stage fields and returns the stored stage.
func (repo *WorkflowRunRepository) UpdateStage(ctx context.Context, stage domain.WorkflowStageRun) (domain.WorkflowStageRun, error) {
	if stage.ID == "" {
		return domain.WorkflowStageRun{}, errors.New("updating workflow stage run: missing id")
	}
	result := repo.db.WithContext(ctx).
		Model(&domain.WorkflowStageRunModel{}).
		Where("id = ?", stage.ID).
		Updates(map[string]any{
			"status":          stage.Status,
			"attempt":         stage.Attempt,
			"accepted_slot":   stage.AcceptedSlot,
			"candidate_count": stage.CandidateCount,
			"error":           stage.Error,
			"started_at":      stage.StartedAt,
			"finished_at":     stage.FinishedAt,
		})
	if result.Error != nil {
		return domain.WorkflowStageRun{}, fmt.Errorf("updating workflow stage run: %w", result.Error)
	}
	if result.RowsAffected == 0 {
		return domain.WorkflowStageRun{}, ErrRecordNotFound
	}
	return stage, nil
}

func (repo *WorkflowRunRepository) listStages(ctx context.Context, runID string) ([]domain.WorkflowStageRun, error) {
	var models []domain.WorkflowStageRunModel
	err := repo.db.WithContext(ctx).
		Where("run_id = ?", runID).
		Order("stage_index ASC").
		Find(&models).Error
	if err != nil {
		return nil, fmt.Errorf("listing workflow stage runs: %w", err)
	}
	stages := make([]domain.WorkflowStageRun, len(models))
	for index, model := range models {
		stages[index] = toWorkflowStageRun(model)
	}
	return stages, nil
}

func toWorkflowRun(model domain.WorkflowRunModel) domain.WorkflowRun {
	return domain.WorkflowRun{
		ID:          model.ID,
		WorkflowID:  model.WorkflowID,
		ProjectID:   model.ProjectID,
		DocumentID:  model.DocumentID,
		SectionID:   model.SectionID,
		Status:      model.Status,
		TriggerMode: model.TriggerMode,
		GraphHash:   model.GraphHash,
		Error:       model.Error,
		StartedAt:   model.StartedAt,
		FinishedAt:  model.FinishedAt,
		CreatedAt:   model.CreatedAt,
		UpdatedAt:   model.UpdatedAt,
	}
}

func toWorkflowRunModel(run domain.WorkflowRun) domain.WorkflowRunModel {
	return domain.WorkflowRunModel{
		ID:          run.ID,
		WorkflowID:  run.WorkflowID,
		ProjectID:   run.ProjectID,
		DocumentID:  run.DocumentID,
		SectionID:   run.SectionID,
		Status:      run.Status,
		TriggerMode: run.TriggerMode,
		GraphHash:   run.GraphHash,
		Error:       run.Error,
		StartedAt:   run.StartedAt,
		FinishedAt:  run.FinishedAt,
		CreatedAt:   run.CreatedAt,
		UpdatedAt:   run.UpdatedAt,
	}
}

func toWorkflowStageRun(model domain.WorkflowStageRunModel) domain.WorkflowStageRun {
	return domain.WorkflowStageRun{
		ID:             model.ID,
		RunID:          model.RunID,
		NodeID:         model.NodeID,
		Label:          model.Label,
		Index:          model.Index,
		Status:         model.Status,
		Attempt:        model.Attempt,
		AcceptedSlot:   model.AcceptedSlot,
		CandidateCount: model.CandidateCount,
		Error:          model.Error,
		StartedAt:      model.StartedAt,
		FinishedAt:     model.FinishedAt,
		CreatedAt:      model.CreatedAt,
		UpdatedAt:      model.UpdatedAt,
	}
}

func toWorkflowStageRunModel(stage domain.WorkflowStageRun) domain.WorkflowStageRunModel {
	return domain.WorkflowStageRunModel{
		ID:             stage.ID,
		RunID:          stage.RunID,
		NodeID:         stage.NodeID,
		Label:          stage.Label,
		Index:          stage.Index,
		Status:         stage.Status,
		Attempt:        stage.Attempt,
		AcceptedSlot:   stage.AcceptedSlot,
		CandidateCount: stage.CandidateCount,
		Error:          stage.Error,
		StartedAt:      stage.StartedAt,
		FinishedAt:     stage.FinishedAt,
		CreatedAt:      stage.CreatedAt,
		UpdatedAt:      stage.UpdatedAt,
	}
}
