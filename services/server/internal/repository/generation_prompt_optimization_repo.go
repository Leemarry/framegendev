package repository

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// GenerationPromptOptimizationRepository persists the before/after pair of a
// storyboard prompt optimization. It is append-only: a later optimization of
// the same section must not overwrite the pair an earlier shot may rely on.
type GenerationPromptOptimizationRepository struct {
	db *gorm.DB
}

// NewGenerationPromptOptimizationRepositoryFromDB creates a repository from an
// existing workspace DB.
func NewGenerationPromptOptimizationRepositoryFromDB(db *gorm.DB) *GenerationPromptOptimizationRepository {
	return &GenerationPromptOptimizationRepository{db: db}
}

// CreateGenerationPromptOptimization stores one optimization snapshot. The task
// ID is the primary key, so retrying the same optimization is idempotent.
func (repo *GenerationPromptOptimizationRepository) CreateGenerationPromptOptimization(
	ctx context.Context,
	optimization domain.GenerationPromptOptimizationModel,
) error {
	if strings.TrimSpace(optimization.ID) == "" {
		return fmt.Errorf("creating prompt optimization: empty id")
	}
	if strings.TrimSpace(optimization.SectionID) == "" && strings.TrimSpace(optimization.HistorySessionID) == "" {
		return fmt.Errorf("creating prompt optimization: empty section and session id")
	}
	err := repo.db.WithContext(ctx).
		Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "id"}}, DoNothing: true}).
		Create(&optimization).Error
	if err != nil {
		return fmt.Errorf("creating prompt optimization: %w", err)
	}
	return nil
}

// ListSessionPromptOptimizations returns snapshots for one generation session and kind.
func (repo *GenerationPromptOptimizationRepository) ListSessionPromptOptimizations(ctx context.Context, sessionID, kind string) ([]domain.GenerationPromptOptimizationModel, error) {
	sessionID = strings.TrimSpace(sessionID)
	kind = strings.TrimSpace(kind)
	if sessionID == "" || kind == "" {
		return nil, fmt.Errorf("listing prompt optimizations: missing session or kind")
	}
	models := []domain.GenerationPromptOptimizationModel{}
	err := repo.db.WithContext(ctx).
		Where("history_session_id = ? AND target_kind = ? AND section_id = ''", sessionID, kind).
		Order("created_at DESC, id DESC").Find(&models).Error
	if err != nil {
		return nil, fmt.Errorf("listing session prompt optimizations: %w", err)
	}
	return models, nil
}

// LatestGenerationPromptOptimization returns the newest snapshot for one
// section, or ErrRecordNotFound when that section has never been optimized.
func (repo *GenerationPromptOptimizationRepository) LatestGenerationPromptOptimization(
	ctx context.Context,
	projectID string,
	documentID string,
	sectionID string,
) (domain.GenerationPromptOptimizationModel, error) {
	projectID = domain.CleanProjectID(projectID)
	documentID = strings.TrimSpace(documentID)
	sectionID = strings.TrimSpace(sectionID)
	if projectID == "" || documentID == "" || sectionID == "" {
		return domain.GenerationPromptOptimizationModel{}, ErrRecordNotFound
	}

	var model domain.GenerationPromptOptimizationModel
	err := repo.db.WithContext(ctx).
		Where("project_id = ? AND document_id = ? AND section_id = ?", projectID, documentID, sectionID).
		Where("target_kind = ? OR target_kind = ''", "video").
		Order("created_at DESC, id DESC").
		First(&model).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return domain.GenerationPromptOptimizationModel{}, ErrRecordNotFound
	}
	if err != nil {
		return domain.GenerationPromptOptimizationModel{}, fmt.Errorf("reading latest prompt optimization: %w", err)
	}
	return model, nil
}

// ListGenerationPromptOptimizations returns a section's snapshots newest first.
func (repo *GenerationPromptOptimizationRepository) ListGenerationPromptOptimizations(
	ctx context.Context,
	projectID string,
	documentID string,
	sectionID string,
	kind string,
) ([]domain.GenerationPromptOptimizationModel, error) {
	projectID = domain.CleanProjectID(projectID)
	documentID = strings.TrimSpace(documentID)
	sectionID = strings.TrimSpace(sectionID)
	if projectID == "" || documentID == "" || sectionID == "" {
		return nil, fmt.Errorf("listing prompt optimizations: missing project, document or section")
	}
	models := []domain.GenerationPromptOptimizationModel{}
	query := repo.db.WithContext(ctx).Where("project_id = ? AND document_id = ? AND section_id = ?", projectID, documentID, sectionID)
	if kind == "video" {
		query = query.Where("target_kind = ? OR target_kind = ''", kind)
	} else if kind != "" {
		query = query.Where("target_kind = ?", kind)
	}
	err := query.Order("created_at DESC, id DESC").Find(&models).Error
	if err != nil {
		return nil, fmt.Errorf("listing prompt optimizations: %w", err)
	}
	return models, nil
}
