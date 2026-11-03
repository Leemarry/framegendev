package repository

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// GenerationBatchRepository persists asynchronous generation batch headers and
// their child items.
//
// 批次的子项在提交成功前没有 generation_tasks 行，因此批次身份与进度必须
// 由独立的两张表承载；这里只做持久化，不解释状态含义。
type GenerationBatchRepository struct {
	db *gorm.DB
}

// NewGenerationBatchRepositoryFromDB creates a repository from an existing workspace DB.
func NewGenerationBatchRepositoryFromDB(db *gorm.DB) *GenerationBatchRepository {
	return &GenerationBatchRepository{db: db}
}

// CreateGenerationBatch stores one batch header together with its ordered items.
func (repo *GenerationBatchRepository) CreateGenerationBatch(
	batch domain.GenerationBatchModel,
	items []domain.GenerationBatchItemModel,
) error {
	if strings.TrimSpace(batch.ID) == "" {
		return fmt.Errorf("creating generation batch: empty id")
	}
	return repo.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&batch).Error; err != nil {
			return fmt.Errorf("creating generation batch: %w", err)
		}
		if len(items) == 0 {
			return nil
		}
		for index := range items {
			items[index].BatchID = batch.ID
		}
		if err := tx.Create(&items).Error; err != nil {
			return fmt.Errorf("creating generation batch items: %w", err)
		}
		return nil
	})
}

// GetGenerationBatch returns one batch header by ID.
func (repo *GenerationBatchRepository) GetGenerationBatch(batchID string) (domain.GenerationBatchModel, error) {
	var model domain.GenerationBatchModel
	err := repo.db.First(&model, "id = ?", strings.TrimSpace(batchID)).Error
	if IsRecordNotFound(err) {
		return domain.GenerationBatchModel{}, ErrRecordNotFound
	}
	if err != nil {
		return domain.GenerationBatchModel{}, fmt.Errorf("getting generation batch: %w", err)
	}
	return model, nil
}

// ListGenerationBatchItems returns the ordered items of one batch.
func (repo *GenerationBatchRepository) ListGenerationBatchItems(batchID string) ([]domain.GenerationBatchItemModel, error) {
	models := []domain.GenerationBatchItemModel{}
	if err := repo.db.
		Where("batch_id = ?", strings.TrimSpace(batchID)).
		Order("batch_index ASC").
		Find(&models).Error; err != nil {
		return nil, fmt.Errorf("listing generation batch items: %w", err)
	}
	return models, nil
}

// UpdateGenerationBatch writes mutable header columns of an existing batch.
func (repo *GenerationBatchRepository) UpdateGenerationBatch(model domain.GenerationBatchModel) error {
	if strings.TrimSpace(model.ID) == "" {
		return nil
	}
	updates := map[string]any{
		"status":      model.Status,
		"total":       model.Total,
		"concurrency": model.Concurrency,
		"started_at":  model.StartedAt,
		"settled_at":  model.SettledAt,
		"canceled_at": model.CanceledAt,
		"error":       model.Error,
		"updated_at":  model.UpdatedAt,
	}
	if err := repo.db.Model(&domain.GenerationBatchModel{}).
		Where("id = ?", model.ID).
		Updates(updates).Error; err != nil {
		return fmt.Errorf("updating generation batch: %w", err)
	}
	return nil
}

// ResumeGenerationBatch claims a paused batch once, without reviving canceled work.
func (repo *GenerationBatchRepository) ResumeGenerationBatch(batchID string) (bool, error) {
	result := repo.db.Model(&domain.GenerationBatchModel{}).
		Where("id = ? AND status = ? AND canceled_at IS NULL", strings.TrimSpace(batchID), "paused").
		Updates(map[string]any{"status": "queued", "updated_at": time.Now().UTC()})
	if result.Error != nil {
		return false, fmt.Errorf("resuming generation batch: %w", result.Error)
	}
	return result.RowsAffected == 1, nil
}

// UpdateGenerationBatchItem writes the phase state of one batch item.
func (repo *GenerationBatchRepository) UpdateGenerationBatchItem(model domain.GenerationBatchItemModel) error {
	if strings.TrimSpace(model.BatchID) == "" || strings.TrimSpace(model.ItemID) == "" {
		return nil
	}
	updates := map[string]any{
		"status":               model.Status,
		"prompt":               model.Prompt,
		"optimized_prompt":     model.OptimizedPrompt,
		"optimization_task_id": model.OptimizationTaskID,
		"optimization_error":   model.OptimizationError,
		"generation_task_id":   model.GenerationTaskID,
		"message":              model.Message,
		"error":                model.Error,
		"error_code":           model.ErrorCode,
		"retryable":            model.Retryable,
		"attempts":             model.Attempts,
		"lease_until":          model.LeaseUntil,
		"updated_at":           model.UpdatedAt,
	}
	result := repo.db.Model(&domain.GenerationBatchItemModel{}).
		Where("batch_id = ? AND item_id = ?", model.BatchID, model.ItemID).
		Updates(updates)
	if result.Error != nil {
		return fmt.Errorf("updating generation batch item: %w", result.Error)
	}
	if result.RowsAffected == 0 {
		return ErrRecordNotFound
	}
	return nil
}

// TransitionGenerationBatchItem atomically advances an item only from the expected phase.
func (repo *GenerationBatchRepository) TransitionGenerationBatchItem(batchID, itemID, from, to, message string, leaseUntil *time.Time) (bool, error) {
	updates := map[string]any{"status": to, "message": message}
	if from == "queued" {
		updates["attempts"] = gorm.Expr("attempts + 1")
		updates["lease_until"] = leaseUntil
	}
	result := repo.db.Model(&domain.GenerationBatchItemModel{}).
		Where("batch_id = ? AND item_id = ? AND status = ?", batchID, itemID, from).
		Updates(updates)
	if result.Error != nil {
		return false, fmt.Errorf("transitioning generation batch item: %w", result.Error)
	}
	return result.RowsAffected == 1, nil
}

// SetGenerationBatchItemGenerationTask binds an item to its submitted generation task.
func (repo *GenerationBatchRepository) SetGenerationBatchItemGenerationTask(
	batchID string,
	itemID string,
	taskID string,
	status string,
) error {
	result := repo.db.Model(&domain.GenerationBatchItemModel{}).
		Where("batch_id = ? AND item_id = ?", strings.TrimSpace(batchID), strings.TrimSpace(itemID)).
		Updates(map[string]any{
			"generation_task_id": strings.TrimSpace(taskID),
			"status":             status,
		})
	if result.Error != nil {
		return fmt.Errorf("binding generation batch item task: %w", result.Error)
	}
	return nil
}

// ListUnsettledGenerationBatches returns batches that still own unfinished work.
// Startup recovery and cancellation both need the same definition of "unsettled".
func (repo *GenerationBatchRepository) ListUnsettledGenerationBatches(limit int) ([]domain.GenerationBatchModel, error) {
	models := []domain.GenerationBatchModel{}
	query := repo.db.
		Where("status IN ?", []string{"queued", "running"}).
		Order("updated_at ASC")
	if limit > 0 {
		query = query.Limit(limit)
	}
	if err := query.Find(&models).Error; err != nil {
		return nil, fmt.Errorf("listing unsettled generation batches: %w", err)
	}
	return models, nil
}

// ListGenerationBatchItemsByStatuses returns items of one batch in a set of phases.
func (repo *GenerationBatchRepository) ListGenerationBatchItemsByStatuses(batchID string, statuses []string) ([]domain.GenerationBatchItemModel, error) {
	models := []domain.GenerationBatchItemModel{}
	if len(statuses) == 0 {
		return models, nil
	}
	if err := repo.db.
		Where("batch_id = ? AND status IN ?", strings.TrimSpace(batchID), statuses).
		Order("batch_index ASC").
		Find(&models).Error; err != nil {
		return nil, fmt.Errorf("listing generation batch items by status: %w", err)
	}
	return models, nil
}

// UpdateGenerationBatchItemsStatus bulk-writes one status for a set of items.
func (repo *GenerationBatchRepository) UpdateGenerationBatchItemsStatus(
	batchID string,
	itemIDs []string,
	status string,
	message string,
) error {
	if len(itemIDs) == 0 {
		return nil
	}
	updates := map[string]any{"status": status}
	if strings.TrimSpace(message) != "" {
		updates["message"] = strings.TrimSpace(message)
	}
	result := repo.db.Model(&domain.GenerationBatchItemModel{}).
		Where("batch_id = ? AND item_id IN ? AND status IN ?", strings.TrimSpace(batchID), itemIDs, []string{"queued", "optimizing"}).
		Updates(updates)
	if result.Error != nil {
		return fmt.Errorf("updating generation batch item statuses: %w", result.Error)
	}
	return nil
}

// UpsertGenerationBatchItem inserts or updates one item row.
func (repo *GenerationBatchRepository) UpsertGenerationBatchItem(model domain.GenerationBatchItemModel) error {
	if strings.TrimSpace(model.BatchID) == "" || strings.TrimSpace(model.ItemID) == "" {
		return fmt.Errorf("upserting generation batch item: missing identity")
	}
	err := repo.db.Clauses(clause.OnConflict{
		Columns: []clause.Column{{Name: "batch_id"}, {Name: "item_id"}},
		DoUpdates: clause.AssignmentColumns([]string{
			"batch_index",
			"status",
			"request_json",
			"prompt",
			"optimized_prompt",
			"optimization_task_id",
			"optimization_error",
			"generation_task_id",
			"message",
			"error",
			"error_code",
			"retryable",
			"attempts",
			"lease_until",
			"updated_at",
		}),
	}).Create(&model).Error
	if err != nil {
		return fmt.Errorf("upserting generation batch item: %w", err)
	}
	return nil
}

// IsGenerationBatchItemNotFound reports whether err means the item row is gone.
func IsGenerationBatchItemNotFound(err error) bool {
	return errors.Is(err, ErrRecordNotFound)
}
