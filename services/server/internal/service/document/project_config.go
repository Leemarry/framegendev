package document

import (
	"fmt"
	"path/filepath"
	"reflect"
	"strings"

	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/shared"
)

// LoadProjectConfig loads the canonical project.media.json config.
func (store *Service) LoadProjectConfig(projectID string) (mediamcp.ProjectConfig, error) {
	if store.initErr != nil {
		return mediamcp.ProjectConfig{}, store.initErr
	}

	store.mu.Lock()
	defer store.mu.Unlock()

	return store.loadProjectConfigUnlocked(projectID)
}

// SaveProjectConfigPatchInput applies a sparse project.media.json patch.
func (store *Service) SaveProjectConfigPatchInput(projectID string, input mediamcp.ProjectConfigPatchInput) (ProjectConfigMutationResult, error) {
	if store.initErr != nil {
		return ProjectConfigMutationResult{}, store.initErr
	}

	store.mu.Lock()
	defer store.mu.Unlock()

	projectID = domain.CleanProjectID(projectID)
	if projectID == "" {
		return ProjectConfigMutationResult{}, fmt.Errorf("projectId is required")
	}

	config, err := store.loadProjectConfigUnlocked(projectID)
	if err != nil {
		return ProjectConfigMutationResult{}, err
	}

	next := config
	if input.Overview != nil {
		if input.Overview.CategoryDefaults != nil {
			next.Overview.CategoryDefaults = normalizeCategoryDefaults(input.Overview.CategoryDefaults)
		}
	}
	if input.Cover != nil {
		next.Cover = normalizeProjectCover(input.Cover)
	}
	if reflect.DeepEqual(next, config) {
		return ProjectConfigMutationResult{Config: config, Changed: false}, nil
	}

	projectDir := store.projectDir(projectID)
	if projectDir == "" {
		return ProjectConfigMutationResult{}, fmt.Errorf("project %s is not registered with projectDir", projectID)
	}
	if err := shared.WriteJSONFile(filepath.Join(projectDir, "project.media.json"), projectManifestFromMCPConfig(next)); err != nil {
		return ProjectConfigMutationResult{}, err
	}
	return ProjectConfigMutationResult{Config: next, Changed: true}, nil
}

func (store *Service) loadProjectConfigUnlocked(projectID string) (mediamcp.ProjectConfig, error) {
	projectID = domain.CleanProjectID(projectID)
	if projectID == "" {
		return mediamcp.ProjectConfig{}, fmt.Errorf("projectId is required")
	}

	model, err := store.workspace.GetProject(projectID)
	if err != nil {
		if repository.IsRecordNotFound(err) {
			return mediamcp.ProjectConfig{}, fmt.Errorf("project %s is not registered", projectID)
		}
		return mediamcp.ProjectConfig{}, fmt.Errorf("reading project %s: %w", projectID, err)
	}
	projects := WorkspaceProjectRecordsFromModels([]workspaceProjectModel{model})
	if len(projects) == 0 {
		return mediamcp.ProjectConfig{}, fmt.Errorf("project %s is not registered", projectID)
	}
	project := projects[0]
	if err := store.ensureProjectLayout(project); err != nil {
		return mediamcp.ProjectConfig{}, err
	}

	manifest, err := shared.ReadProjectManifestFile(filepath.Join(project.ProjectDir, "project.media.json"))
	if err != nil {
		return mediamcp.ProjectConfig{}, err
	}
	return mcpProjectConfigFromManifest(manifest), nil
}

// projectCoverUnlocked reads a project's cover from its manifest. A missing or
// unreadable manifest yields no cover: listing never fails because of a cover.
// The caller must already hold store.mu.
func (store *Service) projectCoverUnlocked(project workspaceProjectRecord) *mediamcp.ProjectCoverConfig {
	projectDir := strings.TrimSpace(project.ProjectDir)
	if project.Status == repository.ProjectStatusTrashed && strings.TrimSpace(project.TrashProjectDir) != "" {
		projectDir = strings.TrimSpace(project.TrashProjectDir)
	}
	if projectDir == "" {
		return nil
	}
	manifest, err := shared.ReadProjectManifestFile(filepath.Join(projectDir, "project.media.json"))
	if err != nil {
		return nil
	}
	return mcpProjectCoverFromManifest(manifest.Cover)
}

func mcpProjectConfigFromManifest(manifest shared.ProjectManifestFile) mediamcp.ProjectConfig {
	return mediamcp.ProjectConfig{
		SchemaVersion: manifest.SchemaVersion,
		ProjectID:     manifest.ProjectID,
		Name:          manifest.Name,
		Description:   manifest.Description,
		Overview: mediamcp.ProjectOverviewConfig{
			CategoryDefaults: normalizeCategoryDefaults(manifest.Overview.CategoryDefaults),
		},
		Cover:     mcpProjectCoverFromManifest(manifest.Cover),
		CreatedAt: manifest.CreatedAt,
	}
}

// mcpProjectCoverFromManifest converts a stored cover to the MCP config shape.
func mcpProjectCoverFromManifest(cover *shared.ProjectManifestCoverFile) *mediamcp.ProjectCoverConfig {
	if cover == nil {
		return nil
	}
	return normalizeProjectCover(&mediamcp.ProjectCoverConfig{
		AssetID:      cover.AssetID,
		URL:          cover.URL,
		RelativePath: cover.RelativePath,
	})
}

// normalizeProjectCover trims a cover and returns nil when every field is empty,
// so an all-empty patch clears the stored cover.
func normalizeProjectCover(cover *mediamcp.ProjectCoverConfig) *mediamcp.ProjectCoverConfig {
	if cover == nil {
		return nil
	}
	normalized := mediamcp.ProjectCoverConfig{
		AssetID:      strings.TrimSpace(cover.AssetID),
		URL:          strings.TrimSpace(cover.URL),
		RelativePath: strings.TrimSpace(cover.RelativePath),
	}
	if normalized.AssetID == "" && normalized.URL == "" && normalized.RelativePath == "" {
		return nil
	}
	return &normalized
}

// normalizeCategoryDefaults trims and drops empty entries; returns nil when empty.
func normalizeCategoryDefaults(defaults map[string]string) map[string]string {
	if len(defaults) == 0 {
		return nil
	}
	normalized := map[string]string{}
	for category, presetID := range defaults {
		category = strings.TrimSpace(category)
		presetID = strings.TrimSpace(presetID)
		if category == "" || category == "style" || presetID == "" {
			continue
		}
		normalized[category] = presetID
	}
	if len(normalized) == 0 {
		return nil
	}
	return normalized
}

func projectManifestFromMCPConfig(config mediamcp.ProjectConfig) shared.ProjectManifestFile {
	cover := normalizeProjectCover(config.Cover)
	var manifestCover *shared.ProjectManifestCoverFile
	if cover != nil {
		manifestCover = &shared.ProjectManifestCoverFile{
			AssetID:      cover.AssetID,
			URL:          cover.URL,
			RelativePath: cover.RelativePath,
		}
	}
	return shared.ProjectManifestFile{
		SchemaVersion: 1,
		ProjectID:     domain.CleanProjectID(config.ProjectID),
		Name:          strings.TrimSpace(config.Name),
		Description:   strings.TrimSpace(config.Description),
		Overview: shared.ProjectManifestOverviewFile{
			CategoryDefaults: normalizeCategoryDefaults(config.Overview.CategoryDefaults),
		},
		Cover:     manifestCover,
		CreatedAt: strings.TrimSpace(config.CreatedAt),
	}
}
