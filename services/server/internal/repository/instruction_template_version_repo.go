package repository

import (
	"context"
	"fmt"
	"strings"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"gorm.io/gorm"
)

// InstructionTemplateVersionRepository persists saved prompt template versions.
type InstructionTemplateVersionRepository struct {
	db *gorm.DB
}

// NewInstructionTemplateVersionRepositoryFromDB creates a repository from an existing settings DB.
func NewInstructionTemplateVersionRepositoryFromDB(db *gorm.DB) *InstructionTemplateVersionRepository {
	return &InstructionTemplateVersionRepository{db: db}
}

// List returns every saved version of one template, newest first.
func (repo *InstructionTemplateVersionRepository) List(
	ctx context.Context,
	templateID string,
) ([]domain.InstructionTemplateVersionModel, error) {
	models := []domain.InstructionTemplateVersionModel{}
	err := repo.db.WithContext(ctx).
		Where("template_id = ?", strings.TrimSpace(templateID)).
		Order("created_at desc, id desc").
		Find(&models).Error
	if err != nil {
		return nil, fmt.Errorf("listing instruction template versions: %w", err)
	}
	return models, nil
}

// Get returns one saved version of one template.
func (repo *InstructionTemplateVersionRepository) Get(
	ctx context.Context,
	templateID string,
	id string,
) (domain.InstructionTemplateVersionModel, error) {
	var model domain.InstructionTemplateVersionModel
	err := repo.db.WithContext(ctx).
		First(&model, "template_id = ? AND id = ?", strings.TrimSpace(templateID), strings.TrimSpace(id)).
		Error
	if IsRecordNotFound(err) {
		return domain.InstructionTemplateVersionModel{}, ErrRecordNotFound
	}
	if err != nil {
		return domain.InstructionTemplateVersionModel{}, fmt.Errorf("getting instruction template version: %w", err)
	}
	return model, nil
}

// ListAll returns every saved version across templates, newest first.
func (repo *InstructionTemplateVersionRepository) ListAll(
	ctx context.Context,
) ([]domain.InstructionTemplateVersionModel, error) {
	models := []domain.InstructionTemplateVersionModel{}
	err := repo.db.WithContext(ctx).
		Order("created_at desc, id desc").
		Find(&models).Error
	if err != nil {
		return nil, fmt.Errorf("listing every instruction template version: %w", err)
	}
	return models, nil
}

// Create stores one saved version.
func (repo *InstructionTemplateVersionRepository) Create(
	ctx context.Context,
	model domain.InstructionTemplateVersionModel,
) error {
	if err := repo.db.WithContext(ctx).Create(&model).Error; err != nil {
		return fmt.Errorf("creating instruction template version: %w", err)
	}
	return nil
}

// Delete removes one saved version of one template.
func (repo *InstructionTemplateVersionRepository) Delete(
	ctx context.Context,
	templateID string,
	id string,
) error {
	err := repo.db.WithContext(ctx).
		Delete(
			&domain.InstructionTemplateVersionModel{},
			"template_id = ? AND id = ?",
			strings.TrimSpace(templateID),
			strings.TrimSpace(id),
		).
		Error
	if err != nil {
		return fmt.Errorf("deleting instruction template version: %w", err)
	}
	return nil
}
