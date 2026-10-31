// Package prompttemplates stores editable system prompt instructions.
package prompttemplates

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/mediago-dev/mediago-drama/packages/instructions/pkg/official"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
)

const (
	sourceOfficial = "official"
	sourceUser     = "user"

	// VersionLimit is the advisory number of saved versions per template. Saving
	// more is allowed; the UI only reminds the user to tidy up.
	VersionLimit = 5
)

// ErrInvalidTemplate reports an invalid prompt template payload.
var ErrInvalidTemplate = errors.New("invalid prompt template")

// ErrVersionNotFound reports a missing saved prompt template version.
var ErrVersionNotFound = errors.New("prompt template version not found")

// PromptTemplate describes an editable system prompt template.
type PromptTemplate struct {
	ID               string `json:"id"`
	Name             string `json:"name"`
	Description      string `json:"description,omitempty"`
	Category         string `json:"category"`
	Content          string `json:"content"`
	Source           string `json:"source"`
	Overridden       bool   `json:"overridden,omitempty"`
	AppliedVersionID string `json:"appliedVersionId,omitempty"`
	VersionCount     int    `json:"versionCount"`
	Order            int    `json:"-"`
	Editable         bool   `json:"editable"`
	Injectable       bool   `json:"injectable"`
}

// PromptTemplateVersion describes one saved prompt template version.
type PromptTemplateVersion struct {
	ID         string    `json:"id"`
	TemplateID string    `json:"templateId"`
	Label      string    `json:"label"`
	Content    string    `json:"content"`
	CreatedAt  time.Time `json:"createdAt"`
	Applied    bool      `json:"applied"`
}

// Repository supplies user instruction template override persistence.
type Repository interface {
	List(ctx context.Context) ([]domain.InstructionTemplateModel, error)
	Upsert(ctx context.Context, model domain.InstructionTemplateModel) error
	Delete(ctx context.Context, id string) error
	ClearAppliedVersionID(ctx context.Context, id string) error
}

// VersionRepository supplies saved prompt template version persistence.
type VersionRepository interface {
	List(ctx context.Context, templateID string) ([]domain.InstructionTemplateVersionModel, error)
	ListAll(ctx context.Context) ([]domain.InstructionTemplateVersionModel, error)
	Create(ctx context.Context, model domain.InstructionTemplateVersionModel) error
	Delete(ctx context.Context, templateID string, id string) error
}

// Service loads official system prompt instructions and saves user overrides.
type Service struct {
	repo     Repository
	versions VersionRepository
	initErr  error
}

// NewServiceWithStore creates a prompt template service with an explicit repository.
func NewServiceWithStore(repo Repository) *Service {
	return NewServiceFromRepository(repo, nil, nil)
}

// NewServiceWithStoreAndVersions creates a version-aware prompt template service.
func NewServiceWithStoreAndVersions(repo Repository, versions VersionRepository) *Service {
	return NewServiceFromRepository(repo, versions, nil)
}

// NewServiceFromRepository creates a prompt template service from repositories.
func NewServiceFromRepository(
	repo Repository,
	versions VersionRepository,
	initErr error,
) *Service {
	return &Service{repo: repo, versions: versions, initErr: initErr}
}

// Load returns editable system prompt instructions.
func (store *Service) Load(ctx context.Context) (map[string]PromptTemplate, error) {
	if err := store.ensureReady(); err != nil {
		return nil, err
	}
	instructions, err := official.Instructions(ctx)
	if err != nil {
		return nil, err
	}
	overrides, err := store.overrideMap(ctx)
	if err != nil {
		return nil, err
	}
	versionCounts, err := store.versionCounts(ctx)
	if err != nil {
		return nil, err
	}
	templates := map[string]PromptTemplate{}
	for _, instruction := range instructions {
		if !instruction.Editable && !instruction.Injectable {
			continue
		}
		var override *domain.InstructionTemplateModel
		if model, ok := overrides[instruction.ID]; ok {
			override = &model
		}
		templates[instruction.ID] = templateFromInstruction(
			instruction,
			override,
			versionCounts[instruction.ID],
		)
	}
	return templates, nil
}

// Get returns one resolved system prompt instruction.
func (store *Service) Get(ctx context.Context, id string) (PromptTemplate, error) {
	id = strings.TrimSpace(id)
	templates, err := store.Load(ctx)
	if err != nil {
		return PromptTemplate{}, err
	}
	template, ok := templates[id]
	if !ok {
		return PromptTemplate{}, fmt.Errorf("%w: template %q is not editable", ErrInvalidTemplate, id)
	}
	return template, nil
}

// Save writes hand-edited content as the applied user override.
//
// Saving content directly detaches the override from any saved version, so the
// version list never claims that hand-edited content came from a version.
func (store *Service) Save(ctx context.Context, id string, template PromptTemplate) (PromptTemplate, error) {
	if err := store.ensureReady(); err != nil {
		return PromptTemplate{}, err
	}
	id = strings.TrimSpace(id)
	if strings.TrimSpace(template.ID) == "" {
		template.ID = id
	}
	if err := validateTemplate(id, template); err != nil {
		return PromptTemplate{}, err
	}
	if _, err := store.editableInstruction(ctx, id); err != nil {
		return PromptTemplate{}, err
	}
	if err := store.repo.Upsert(ctx, domain.InstructionTemplateModel{
		ID:               id,
		Content:          normalizeContent(template.Content),
		AppliedVersionID: "",
	}); err != nil {
		return PromptTemplate{}, err
	}
	return store.Get(ctx, id)
}

// SaveVersion stores one version snapshot and applies it immediately.
func (store *Service) SaveVersion(
	ctx context.Context,
	id string,
	content string,
	label string,
) (PromptTemplate, PromptTemplateVersion, error) {
	if err := store.ensureVersionsReady(); err != nil {
		return PromptTemplate{}, PromptTemplateVersion{}, err
	}
	id = strings.TrimSpace(id)
	if _, err := store.editableInstruction(ctx, id); err != nil {
		return PromptTemplate{}, PromptTemplateVersion{}, err
	}
	normalized := normalizeContent(content)
	if normalized == "" {
		return PromptTemplate{}, PromptTemplateVersion{}, fmt.Errorf("%w: content is required", ErrInvalidTemplate)
	}
	versionID, err := newVersionID()
	if err != nil {
		return PromptTemplate{}, PromptTemplateVersion{}, err
	}
	model := domain.InstructionTemplateVersionModel{
		ID:         versionID,
		TemplateID: id,
		Label:      normalizeVersionLabel(label),
		Content:    normalized,
	}
	if err := store.versions.Create(ctx, model); err != nil {
		return PromptTemplate{}, PromptTemplateVersion{}, err
	}
	if err := store.repo.Upsert(ctx, domain.InstructionTemplateModel{
		ID:               id,
		Content:          normalized,
		AppliedVersionID: versionID,
	}); err != nil {
		return PromptTemplate{}, PromptTemplateVersion{}, err
	}
	template, err := store.Get(ctx, id)
	if err != nil {
		return PromptTemplate{}, PromptTemplateVersion{}, err
	}
	return template, versionFromModel(model, versionID), nil
}

// Versions returns every saved version of one template, newest first.
func (store *Service) Versions(ctx context.Context, id string) ([]PromptTemplateVersion, error) {
	if err := store.ensureVersionsReady(); err != nil {
		return nil, err
	}
	id = strings.TrimSpace(id)
	template, err := store.Get(ctx, id)
	if err != nil {
		return nil, err
	}
	models, err := store.versions.List(ctx, id)
	if err != nil {
		return nil, err
	}
	versions := make([]PromptTemplateVersion, 0, len(models))
	for _, model := range models {
		versions = append(versions, versionFromModel(model, template.AppliedVersionID))
	}
	return versions, nil
}

// ApplyVersion makes one saved version the content rendered at runtime.
func (store *Service) ApplyVersion(
	ctx context.Context,
	id string,
	versionID string,
) (PromptTemplate, error) {
	if err := store.ensureVersionsReady(); err != nil {
		return PromptTemplate{}, err
	}
	id = strings.TrimSpace(id)
	versionID = strings.TrimSpace(versionID)
	if _, err := store.editableInstruction(ctx, id); err != nil {
		return PromptTemplate{}, err
	}
	models, err := store.versions.List(ctx, id)
	if err != nil {
		return PromptTemplate{}, err
	}
	var applied *domain.InstructionTemplateVersionModel
	for index, model := range models {
		if model.ID == versionID {
			applied = &models[index]
			break
		}
	}
	if applied == nil {
		return PromptTemplate{}, fmt.Errorf("%w: version %q of template %q", ErrVersionNotFound, versionID, id)
	}
	if err := store.repo.Upsert(ctx, domain.InstructionTemplateModel{
		ID:               id,
		Content:          normalizeContent(applied.Content),
		AppliedVersionID: applied.ID,
	}); err != nil {
		return PromptTemplate{}, err
	}
	return store.Get(ctx, id)
}

// DeleteVersion removes one saved version and keeps rendered content intact.
func (store *Service) DeleteVersion(
	ctx context.Context,
	id string,
	versionID string,
) (PromptTemplate, error) {
	if err := store.ensureVersionsReady(); err != nil {
		return PromptTemplate{}, err
	}
	id = strings.TrimSpace(id)
	versionID = strings.TrimSpace(versionID)
	if _, err := store.editableInstruction(ctx, id); err != nil {
		return PromptTemplate{}, err
	}
	if err := store.versions.Delete(ctx, id, versionID); err != nil {
		return PromptTemplate{}, err
	}
	overrides, err := store.overrideMap(ctx)
	if err != nil {
		return PromptTemplate{}, err
	}
	if override, ok := overrides[id]; ok && strings.TrimSpace(override.AppliedVersionID) == versionID {
		if err := store.repo.ClearAppliedVersionID(ctx, id); err != nil {
			return PromptTemplate{}, err
		}
	}
	return store.Get(ctx, id)
}

// Reset removes one user prompt instruction override and restores the official default.
func (store *Service) Reset(ctx context.Context, id string) (PromptTemplate, error) {
	if err := store.ensureReady(); err != nil {
		return PromptTemplate{}, err
	}
	id = strings.TrimSpace(id)
	instruction, err := store.editableInstruction(ctx, id)
	if err != nil {
		return PromptTemplate{}, err
	}
	if err := store.repo.Delete(ctx, id); err != nil {
		return PromptTemplate{}, err
	}
	versionCounts, err := store.versionCounts(ctx)
	if err != nil {
		return PromptTemplate{}, err
	}
	return templateFromInstruction(instruction, nil, versionCounts[id]), nil
}

// OrderedTemplates returns prompt templates in system prompt assembly order.
func OrderedTemplates(templateMap map[string]PromptTemplate) []PromptTemplate {
	templates := make([]PromptTemplate, 0, len(templateMap))
	for _, template := range templateMap {
		templates = append(templates, template)
	}
	sort.SliceStable(templates, func(first, second int) bool {
		if templates[first].Order != templates[second].Order {
			return templates[first].Order < templates[second].Order
		}
		return templates[first].ID < templates[second].ID
	})
	return templates
}

// InjectableTemplates returns templates that belong in the agent instruction UI.
func InjectableTemplates(templateMap map[string]PromptTemplate) []PromptTemplate {
	ordered := OrderedTemplates(templateMap)
	templates := make([]PromptTemplate, 0, len(ordered))
	for _, template := range ordered {
		if template.Injectable {
			templates = append(templates, template)
		}
	}
	return templates
}

// AssistantTemplates returns single-purpose helper prompts that are editable
// but never injected into the agent system prompt.
func AssistantTemplates(templateMap map[string]PromptTemplate) []PromptTemplate {
	ordered := OrderedTemplates(templateMap)
	templates := make([]PromptTemplate, 0, len(ordered))
	for _, template := range ordered {
		if template.Category == official.CategoryAssistant {
			templates = append(templates, template)
		}
	}
	return templates
}

func (store *Service) ensureReady() error {
	if store == nil {
		return errors.New("prompt template service is nil")
	}
	if store.initErr != nil {
		return store.initErr
	}
	if store.repo == nil {
		return errors.New("prompt template repository is nil")
	}
	return nil
}

func (store *Service) ensureVersionsReady() error {
	if err := store.ensureReady(); err != nil {
		return err
	}
	if store.versions == nil {
		return errors.New("prompt template version repository is nil")
	}
	return nil
}

// editableInstruction resolves one official instruction that accepts user edits.
func (store *Service) editableInstruction(
	ctx context.Context,
	id string,
) (official.Instruction, error) {
	instruction, err := official.InstructionByID(ctx, id)
	if errors.Is(err, official.ErrInstructionNotFound) {
		return official.Instruction{}, fmt.Errorf("%w: template %q is not editable", ErrInvalidTemplate, id)
	}
	if err != nil {
		return official.Instruction{}, err
	}
	if !instruction.Editable {
		return official.Instruction{}, fmt.Errorf("%w: template %q is not editable", ErrInvalidTemplate, id)
	}
	return instruction, nil
}

func (store *Service) overrideMap(ctx context.Context) (map[string]domain.InstructionTemplateModel, error) {
	models, err := store.repo.List(ctx)
	if err != nil {
		return nil, err
	}
	overrides := make(map[string]domain.InstructionTemplateModel, len(models))
	for _, model := range models {
		overrides[strings.TrimSpace(model.ID)] = model
	}
	return overrides, nil
}

// versionCounts returns saved version totals per template. A missing version
// repository keeps history features off without breaking the basic editor.
func (store *Service) versionCounts(ctx context.Context) (map[string]int, error) {
	counts := map[string]int{}
	if store.versions == nil {
		return counts, nil
	}
	models, err := store.versions.ListAll(ctx)
	if err != nil {
		return nil, err
	}
	for _, model := range models {
		counts[strings.TrimSpace(model.TemplateID)]++
	}
	return counts, nil
}

func templateFromInstruction(
	instruction official.Instruction,
	override *domain.InstructionTemplateModel,
	versionCount int,
) PromptTemplate {
	content := instruction.Body
	source := sourceOfficial
	overridden := false
	appliedVersionID := ""
	if override != nil {
		content = override.Content
		source = sourceUser
		overridden = true
		appliedVersionID = strings.TrimSpace(override.AppliedVersionID)
	}
	return PromptTemplate{
		ID:               instruction.ID,
		Name:             instruction.Name,
		Description:      instruction.Description,
		Category:         instruction.Category,
		Content:          normalizeContent(content),
		Source:           source,
		Overridden:       overridden,
		AppliedVersionID: appliedVersionID,
		VersionCount:     versionCount,
		Order:            instruction.Order,
		Editable:         instruction.Editable,
		Injectable:       instruction.Injectable,
	}
}

func versionFromModel(
	model domain.InstructionTemplateVersionModel,
	appliedVersionID string,
) PromptTemplateVersion {
	return PromptTemplateVersion{
		ID:         model.ID,
		TemplateID: model.TemplateID,
		Label:      model.Label,
		Content:    normalizeContent(model.Content),
		CreatedAt:  model.CreatedAt,
		Applied:    model.ID != "" && model.ID == strings.TrimSpace(appliedVersionID),
	}
}

func validateTemplate(id string, template PromptTemplate) error {
	if !isSafeTemplateID(id) {
		return fmt.Errorf("%w: template id is required", ErrInvalidTemplate)
	}
	if strings.TrimSpace(template.ID) != id {
		return fmt.Errorf("%w: template id must match path id %q", ErrInvalidTemplate, id)
	}
	if strings.TrimSpace(template.Content) == "" {
		return fmt.Errorf("%w: content is required", ErrInvalidTemplate)
	}
	return nil
}

func normalizeContent(content string) string {
	text := strings.TrimSpace(strings.ReplaceAll(content, "\r\n", "\n"))
	if text == "" {
		return ""
	}
	return text + "\n"
}

func normalizeVersionLabel(label string) string {
	text := strings.TrimSpace(strings.ReplaceAll(label, "\r\n", " "))
	if len([]rune(text)) > 60 {
		return string([]rune(text)[:60])
	}
	return text
}

func newVersionID() (string, error) {
	buffer := make([]byte, 8)
	if _, err := rand.Read(buffer); err != nil {
		return "", fmt.Errorf("generating prompt template version id: %w", err)
	}
	return "ver-" + hex.EncodeToString(buffer), nil
}

func isSafeTemplateID(id string) bool {
	id = strings.TrimSpace(id)
	if id == "" || id == "." || id == ".." || strings.ContainsAny(id, `/\`) {
		return false
	}
	for index, char := range id {
		valid := char >= 'a' && char <= 'z' ||
			char >= 'A' && char <= 'Z' ||
			char >= '0' && char <= '9' ||
			char == '-' ||
			char == '_'
		if !valid {
			return false
		}
		if index == 0 && (char == '-' || char == '_') {
			return false
		}
	}
	return true
}
