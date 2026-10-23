package generation

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/http/dto"
	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/timestamp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
)

// GenerationPresetRecord is a user-saved generation preset.
type GenerationPresetRecord = dto.GenerationPresetRecord

// SaveGenerationPresetRequest creates or replaces a generation preset.
type SaveGenerationPresetRequest = dto.SaveGenerationPresetRequest

const (
	generationPresetKindImage     = "image"
	generationPresetKindVideo     = "video"
	generationPresetNameMaxLength = 100
)

// GenerationPresetService persists user-saved generation presets per project.
type GenerationPresetService struct {
	repo    *repository.GenerationPresetRepository
	initErr error
}

// NewGenerationPresetServiceFromRepository returns a preset service backed by an
// already constructed repository.
func NewGenerationPresetServiceFromRepository(repo *repository.GenerationPresetRepository, initErr error) *GenerationPresetService {
	service := &GenerationPresetService{repo: repo, initErr: initErr}
	if service.initErr == nil && service.repo == nil {
		service.initErr = errors.New("generation preset repository is nil")
	}
	return service
}

// ListGenerationPresets returns presets for one project and generation kind.
func (service *GenerationPresetService) ListGenerationPresets(projectID, kind string) ([]GenerationPresetRecord, error) {
	if service.initErr != nil {
		return nil, service.initErr
	}
	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return nil, errors.New("projectId is required")
	}
	normalizedKind, err := normalizeGenerationPresetKind(kind)
	if err != nil {
		return nil, err
	}
	models, err := service.repo.ListGenerationPresets(projectID, normalizedKind)
	if err != nil {
		return nil, err
	}
	records := make([]GenerationPresetRecord, 0, len(models))
	for _, model := range models {
		records = append(records, generationPresetRecordFromModel(model))
	}
	return records, nil
}

// SaveGenerationPreset creates a preset or replaces the payload of the same name.
func (service *GenerationPresetService) SaveGenerationPreset(request SaveGenerationPresetRequest) (GenerationPresetRecord, error) {
	if service.initErr != nil {
		return GenerationPresetRecord{}, service.initErr
	}
	projectID := strings.TrimSpace(request.ProjectID)
	if projectID == "" {
		return GenerationPresetRecord{}, errors.New("projectId is required")
	}
	normalizedKind, err := normalizeGenerationPresetKind(request.Kind)
	if err != nil {
		return GenerationPresetRecord{}, err
	}
	name := strings.TrimSpace(request.Name)
	if name == "" {
		return GenerationPresetRecord{}, errors.New("预设名称不能为空")
	}
	if utf8.RuneCountInString(name) > generationPresetNameMaxLength {
		return GenerationPresetRecord{}, fmt.Errorf("预设名称不能超过 %d 个字符", generationPresetNameMaxLength)
	}
	payload := bytes.TrimSpace(request.Payload)
	if len(payload) == 0 || payload[0] != '{' || !json.Valid(payload) {
		return GenerationPresetRecord{}, errors.New("预设内容必须是 JSON 对象")
	}

	createdAt := timestamp.NowRFC3339Nano()
	id := uuid.NewString()
	existing, err := service.repo.GetGenerationPreset(projectID, normalizedKind, name)
	switch {
	case err == nil:
		// Keep the existing ID and creation time so references stay stable.
		id = existing.ID
		if !existing.CreatedAt.IsZero() {
			createdAt = domain.StringFromTime(existing.CreatedAt)
		}
	case repository.IsRecordNotFound(err):
	default:
		return GenerationPresetRecord{}, err
	}

	updatedAt := timestamp.NowRFC3339Nano()
	if err := service.repo.UpsertGenerationPreset(domain.GenerationPresetModel{
		ID:          id,
		ProjectID:   projectID,
		Kind:        normalizedKind,
		Name:        name,
		PayloadJSON: string(payload),
		CreatedAt:   domain.TimeFromString(createdAt),
		UpdatedAt:   domain.TimeFromString(updatedAt),
	}); err != nil {
		return GenerationPresetRecord{}, err
	}

	return generationPresetRecordFromModel(domain.GenerationPresetModel{
		ID:          id,
		ProjectID:   projectID,
		Kind:        normalizedKind,
		Name:        name,
		PayloadJSON: string(payload),
		CreatedAt:   domain.TimeFromString(createdAt),
		UpdatedAt:   domain.TimeFromString(updatedAt),
	}), nil
}

// DeleteGenerationPreset removes one preset scoped to a project.
func (service *GenerationPresetService) DeleteGenerationPreset(projectID, id string) error {
	if service.initErr != nil {
		return service.initErr
	}
	projectID = strings.TrimSpace(projectID)
	id = strings.TrimSpace(id)
	if projectID == "" || id == "" {
		return errors.New("projectId and preset id are required")
	}
	return service.repo.DeleteGenerationPreset(projectID, id)
}

func normalizeGenerationPresetKind(kind string) (string, error) {
	switch strings.TrimSpace(kind) {
	case "", generationPresetKindImage:
		return generationPresetKindImage, nil
	case generationPresetKindVideo:
		return generationPresetKindVideo, nil
	default:
		return "", fmt.Errorf("unsupported generation preset kind %q", kind)
	}
}

func generationPresetRecordFromModel(model domain.GenerationPresetModel) GenerationPresetRecord {
	return GenerationPresetRecord{
		ID:        model.ID,
		ProjectID: model.ProjectID,
		Kind:      model.Kind,
		Name:      model.Name,
		Payload:   json.RawMessage(model.PayloadJSON),
		CreatedAt: domain.StringFromTime(model.CreatedAt),
		UpdatedAt: domain.StringFromTime(model.UpdatedAt),
	}
}
