package repository

import (
	"fmt"
	"strings"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"gorm.io/gorm"
)

// UpscaleJobRepository persists upscale jobs so polling and result import stay
// idempotent across requests and server restarts.
type UpscaleJobRepository struct {
	db *gorm.DB
}

// NewUpscaleJobRepositoryFromDB creates a repository from an existing workspace DB.
func NewUpscaleJobRepositoryFromDB(db *gorm.DB) *UpscaleJobRepository {
	return &UpscaleJobRepository{db: db}
}

// CreateUpscaleJob inserts one job record.
func (repo *UpscaleJobRepository) CreateUpscaleJob(model domain.UpscaleJobModel) error {
	if err := repo.db.Create(&model).Error; err != nil {
		return fmt.Errorf("creating upscale job: %w", err)
	}
	return nil
}

// GetUpscaleJob loads one job scoped to a project.
func (repo *UpscaleJobRepository) GetUpscaleJob(projectID, id string) (domain.UpscaleJobModel, error) {
	var model domain.UpscaleJobModel
	err := repo.db.
		Where("project_id = ? AND id = ?", strings.TrimSpace(projectID), strings.TrimSpace(id)).
		First(&model).Error
	if IsRecordNotFound(err) {
		return domain.UpscaleJobModel{}, ErrRecordNotFound
	}
	if err != nil {
		return domain.UpscaleJobModel{}, fmt.Errorf("getting upscale job: %w", err)
	}
	return model, nil
}

// ListUnfinishedUpscaleJobs returns jobs still waiting on the microservice.
//
// 任务推进不能只靠前端轮询：用户刷新页面、关掉标签后前端就没人调 Get，
// 微服务算完的结果会一直悬着不入库。服务端推进器靠这份清单把活干完。
func (repo *UpscaleJobRepository) ListUnfinishedUpscaleJobs(createdAfter time.Time, limit int) ([]domain.UpscaleJobModel, error) {
	var models []domain.UpscaleJobModel
	err := repo.db.
		Where("status IN ?", []string{
			string(domain.UpscaleJobQueued),
			string(domain.UpscaleJobRunning),
		}).
		Where("created_at > ?", createdAfter).
		Order("created_at asc").
		Limit(limit).
		Find(&models).Error
	if err != nil {
		return nil, fmt.Errorf("listing unfinished upscale jobs: %w", err)
	}
	return models, nil
}

// UpdateUpscaleJob writes the mutable columns of a job record.
func (repo *UpscaleJobRepository) UpdateUpscaleJob(model domain.UpscaleJobModel) error {
	result := repo.db.Model(&domain.UpscaleJobModel{}).
		Where("id = ?", model.ID).
		Updates(map[string]any{
			"status":          model.Status,
			"progress":        model.Progress,
			"result_asset_id": model.ResultAssetID,
			"error":           model.Error,
			"width":           model.Width,
			"height":          model.Height,
			"updated_at":      model.UpdatedAt,
		})
	if result.Error != nil {
		return fmt.Errorf("updating upscale job: %w", result.Error)
	}
	if result.RowsAffected == 0 {
		return ErrRecordNotFound
	}
	return nil
}
