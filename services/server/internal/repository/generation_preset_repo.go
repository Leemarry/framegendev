package repository

import (
	"fmt"
	"strings"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// GenerationPresetRepository persists user-saved generation presets by project.
type GenerationPresetRepository struct {
	db *gorm.DB
}

// NewGenerationPresetRepository creates a repository backed by the settings database.
func NewGenerationPresetRepository(dbPath string) (*GenerationPresetRepository, error) {
	db, err := OpenSettingsDB(dbPath)
	if err != nil {
		return nil, fmt.Errorf("opening generation preset repository database: %w", err)
	}
	return NewGenerationPresetRepositoryFromDB(db), nil
}

// NewGenerationPresetRepositoryFromDB creates a repository from an existing settings DB.
func NewGenerationPresetRepositoryFromDB(db *gorm.DB) *GenerationPresetRepository {
	return &GenerationPresetRepository{db: db}
}

// ListGenerationPresets returns presets for one project and generation kind.
func (repo *GenerationPresetRepository) ListGenerationPresets(projectID, kind string) ([]domain.GenerationPresetModel, error) {
	var models []domain.GenerationPresetModel
	err := repo.db.
		Where("project_id = ? AND kind = ?", strings.TrimSpace(projectID), strings.TrimSpace(kind)).
		Order("updated_at DESC").
		Find(&models).Error
	if err != nil {
		return nil, fmt.Errorf("listing generation presets: %w", err)
	}
	return models, nil
}

// GetGenerationPreset returns one preset identified by project, kind and name.
func (repo *GenerationPresetRepository) GetGenerationPreset(projectID, kind, name string) (domain.GenerationPresetModel, error) {
	var model domain.GenerationPresetModel
	err := repo.db.
		Where("project_id = ? AND kind = ? AND name = ?", strings.TrimSpace(projectID), strings.TrimSpace(kind), strings.TrimSpace(name)).
		First(&model).Error
	if IsRecordNotFound(err) {
		return domain.GenerationPresetModel{}, ErrRecordNotFound
	}
	if err != nil {
		return domain.GenerationPresetModel{}, fmt.Errorf("getting generation preset: %w", err)
	}
	return model, nil
}

// UpsertGenerationPreset inserts a preset or replaces the payload of the same name.
func (repo *GenerationPresetRepository) UpsertGenerationPreset(model domain.GenerationPresetModel) error {
	err := repo.db.Clauses(clause.OnConflict{
		Columns: []clause.Column{{Name: "project_id"}, {Name: "kind"}, {Name: "name"}},
		DoUpdates: clause.AssignmentColumns([]string{
			"payload_json",
			"updated_at",
		}),
	}).Create(&model).Error
	if err != nil {
		return fmt.Errorf("upserting generation preset: %w", err)
	}
	return nil
}

// DeleteGenerationPreset removes one preset scoped to a project.
func (repo *GenerationPresetRepository) DeleteGenerationPreset(projectID, id string) error {
	result := repo.db.
		Where("project_id = ? AND id = ?", strings.TrimSpace(projectID), strings.TrimSpace(id)).
		Delete(&domain.GenerationPresetModel{})
	if result.Error != nil {
		return fmt.Errorf("deleting generation preset: %w", result.Error)
	}
	if result.RowsAffected == 0 {
		return ErrRecordNotFound
	}
	return nil
}
