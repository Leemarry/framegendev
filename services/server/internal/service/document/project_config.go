package document

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"reflect"
	"strings"
	"time"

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

// RestoreProjectStyleReferences recovers the current style's project assets
// after a package is moved, without modifying the style version or source files.
func (store *Service) RestoreProjectStyleReferences(projectID string) (map[string]string, error) {
	config, err := store.LoadProjectConfig(projectID)
	if err != nil {
		return nil, err
	}
	resolved := map[string]string{}
	if len(config.StyleVersions) == 0 {
		return resolved, nil
	}
	var current struct {
		ReferenceAssetIDs []string                              `json:"referenceAssetIds"`
		ReferenceAssets   []mediamcp.ProjectStyleAssetReference `json:"referenceAssets"`
		Deleted           bool                                  `json:"deleted"`
	}
	for i := len(config.StyleVersions) - 1; i >= 0; i-- {
		current.ReferenceAssetIDs = nil
		current.ReferenceAssets = nil
		current.Deleted = false
		if err := json.Unmarshal(config.StyleVersions[i], &current); err != nil {
			return nil, fmt.Errorf("读取风格参考记录: %w", err)
		}
		if !current.Deleted {
			break
		}
	}
	if current.Deleted {
		return resolved, nil
	}
	if len(current.ReferenceAssetIDs) == 0 {
		return resolved, nil
	}
	if store.projectStyleReferenceRestorer == nil {
		return nil, fmt.Errorf("风格参考图恢复功能不可用")
	}
	metadata := map[string]mediamcp.ProjectStyleAssetReference{}
	for _, reference := range current.ReferenceAssets {
		if reference.AssetID == "" || metadata[reference.AssetID].AssetID != "" {
			return nil, fmt.Errorf("风格参考图的项目文件记录无效")
		}
		metadata[reference.AssetID] = reference
	}
	for _, id := range current.ReferenceAssetIDs {
		reference, ok := metadata[id]
		if !ok {
			return nil, fmt.Errorf("风格参考图 %q 没有可恢复的项目文件记录，请重新选择", id)
		}
		actualID, err := store.projectStyleReferenceRestorer(projectID, reference)
		if err != nil {
			return nil, fmt.Errorf("恢复风格参考图 %q: %w", id, err)
		}
		resolved[id] = actualID
	}
	return resolved, nil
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
	if input.DeleteStyleVersion != nil {
		id := strings.TrimSpace(*input.DeleteStyleVersion)
		if id == "" || input.Style != nil {
			return ProjectConfigMutationResult{}, fmt.Errorf("请选择要删除的风格版本")
		}
		next.StyleVersions = append([]json.RawMessage(nil), config.StyleVersions...)
		found := false
		for i, raw := range config.StyleVersions {
			var fields map[string]json.RawMessage
			var version string
			if err := json.Unmarshal(raw, &fields); err != nil || fields == nil || json.Unmarshal(fields["version"], &version) != nil || version == "" {
				return ProjectConfigMutationResult{}, fmt.Errorf("项目风格历史数据无效，未保存更改")
			}
			if version != id {
				continue
			}
			if found {
				return ProjectConfigMutationResult{}, fmt.Errorf("项目风格版本重复，未保存更改")
			}
			found = true
			fields["deleted"] = json.RawMessage("true")
			updated, err := json.Marshal(fields)
			if err != nil {
				return ProjectConfigMutationResult{}, fmt.Errorf("更新风格版本: %w", err)
			}
			next.StyleVersions[i] = updated
		}
		if !found {
			return ProjectConfigMutationResult{}, fmt.Errorf("找不到所选项目风格版本")
		}
	}
	if input.Style != nil {
		name := strings.TrimSpace(input.Style.Name)
		prompt := strings.TrimSpace(input.Style.Prompt)
		if name == "" || prompt == "" {
			return ProjectConfigMutationResult{}, fmt.Errorf("项目风格名称和描述不能为空")
		}
		var referenceIDs []string
		var referenceAssets []mediamcp.ProjectStyleAssetReference
		seen := map[string]bool{}
		for _, id := range input.Style.ReferenceAssetIDs {
			id = strings.TrimSpace(id)
			if id == "" || seen[id] {
				continue
			}
			if store.projectStyleReferenceValidator == nil {
				return ProjectConfigMutationResult{}, fmt.Errorf("项目风格参考图校验不可用")
			}
			asset, err := store.projectStyleReferenceValidator(projectID, id)
			if err != nil {
				return ProjectConfigMutationResult{}, fmt.Errorf("校验风格参考图 %q: %w", id, err)
			}
			if asset.AssetID != id || asset.RelativePath == "" || asset.SHA256 == "" {
				return ProjectConfigMutationResult{}, fmt.Errorf("风格参考图 %q 的项目文件信息无效", id)
			}
			seen[id] = true
			referenceIDs = append(referenceIDs, id)
			referenceAssets = append(referenceAssets, asset)
		}
		versions := map[string]bool{}
		for _, raw := range config.StyleVersions {
			var old struct {
				Version           string   `json:"version"`
				Name              string   `json:"name"`
				Prompt            string   `json:"prompt"`
				ReferenceAssetIDs []string `json:"referenceAssetIds"`
			}
			if err := json.Unmarshal(raw, &old); err != nil || strings.TrimSpace(old.Version) == "" || strings.TrimSpace(old.Prompt) == "" || versions[old.Version] {
				return ProjectConfigMutationResult{}, fmt.Errorf("项目风格历史数据无效，未保存更改")
			}
			versions[old.Version] = true
		}
		versionTime := time.Now().UTC()
		versionID := versionTime.Format(time.RFC3339Nano)
		for versions[versionID] {
			versionTime = versionTime.Add(time.Nanosecond)
			versionID = versionTime.Format(time.RFC3339Nano)
		}
		record, err := json.Marshal(struct {
			Version           string                                `json:"version"`
			Name              string                                `json:"name"`
			Prompt            string                                `json:"prompt"`
			ReferenceAssetIDs []string                              `json:"referenceAssetIds,omitempty"`
			ReferenceAssets   []mediamcp.ProjectStyleAssetReference `json:"referenceAssets,omitempty"`
		}{Version: versionID, Name: name, Prompt: prompt, ReferenceAssetIDs: referenceIDs, ReferenceAssets: referenceAssets})
		if err != nil {
			return ProjectConfigMutationResult{}, fmt.Errorf("encoding project style: %w", err)
		}
		next.StyleVersions = append(append([]json.RawMessage(nil), config.StyleVersions...), record)
	}
	if reflect.DeepEqual(next, config) {
		return ProjectConfigMutationResult{Config: config, Changed: false}, nil
	}

	projectDir := store.projectDir(projectID)
	if projectDir == "" {
		return ProjectConfigMutationResult{}, fmt.Errorf("project %s is not registered with projectDir", projectID)
	}
	if err := shared.WriteProjectManifestFile(filepath.Join(projectDir, "project.media.json"), projectManifestFromMCPConfig(next)); err != nil {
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
		Cover:                       mcpProjectCoverFromManifest(manifest.Cover),
		StyleVersions:               manifest.StyleVersions,
		ProjectStyleSupported:       true,
		ProjectStyleDeleteSupported: true,
		CreatedAt:                   manifest.CreatedAt,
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
		Cover:         manifestCover,
		StyleVersions: config.StyleVersions,
		CreatedAt:     strings.TrimSpace(config.CreatedAt),
	}
}
