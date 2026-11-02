package document

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
)

func TestWorkspaceStateServiceProjectConfig(t *testing.T) {
	store := newWorkspaceStateService(t, t.TempDir())
	if store.initErr != nil {
		t.Fatalf("initializing workspace store: %v", store.initErr)
	}
	projectID := "config-project"
	projectDir := requireTestProject(t, store, projectID)

	config, err := store.LoadProjectConfig(projectID)
	if err != nil {
		t.Fatalf("LoadProjectConfig returned error: %v", err)
	}
	if config.SchemaVersion != 1 ||
		config.ProjectID != projectID ||
		config.Name != projectID ||
		config.Description != "" ||
		len(config.Overview.CategoryDefaults) != 0 ||
		config.CreatedAt == "" {
		t.Fatalf("config = %#v, want minimal project config", config)
	}

	categoryDefaults := map[string]string{"extra": "video-cinematic-shot", "style": "realistic"}
	result, err := store.SaveProjectConfigPatchInput(projectID, mediamcp.ProjectConfigPatchInput{
		Overview: &mediamcp.ProjectOverviewConfigPatch{CategoryDefaults: categoryDefaults},
	})
	if err != nil {
		t.Fatalf("SaveProjectConfigPatchInput returned error: %v", err)
	}
	if !result.Changed ||
		result.Config.Overview.CategoryDefaults["extra"] != "video-cinematic-shot" ||
		result.Config.Overview.CategoryDefaults["style"] != "" {
		t.Fatalf("result = %#v, want changed category defaults", result)
	}

	data, err := os.ReadFile(filepath.Join(projectDir, "project.media.json"))
	if err != nil {
		t.Fatalf("reading project manifest: %v", err)
	}
	rawManifest := map[string]any{}
	if err := json.Unmarshal(data, &rawManifest); err != nil {
		t.Fatalf("decoding raw manifest: %v", err)
	}
	if _, ok := rawManifest["directories"]; ok {
		t.Fatalf("manifest should not include directories: %s", string(data))
	}
	if _, ok := rawManifest["updatedAt"]; ok {
		t.Fatalf("manifest should not include updatedAt: %s", string(data))
	}
	overview, ok := rawManifest["overview"].(map[string]any)
	defaults, ok := overview["categoryDefaults"].(map[string]any)
	if !ok || defaults["extra"] != "video-cinematic-shot" || defaults["style"] != nil {
		t.Fatalf("overview = %#v, want category defaults persisted", rawManifest["overview"])
	}

	empty, err := store.SaveProjectConfigPatchInput(projectID, mediamcp.ProjectConfigPatchInput{})
	if err != nil {
		t.Fatalf("empty SaveProjectConfigPatchInput returned error: %v", err)
	}
	if empty.Changed || empty.Config.Overview.CategoryDefaults["extra"] != "video-cinematic-shot" {
		t.Fatalf("empty result = %#v, want unchanged category defaults", empty)
	}
}

func TestProjectConfigPatchPreservesUnknownManifestFields(t *testing.T) {
	store := newWorkspaceStateService(t, t.TempDir())
	projectID := "config-preservation"
	projectDir := requireTestProject(t, store, projectID)
	path := filepath.Join(projectDir, "project.media.json")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var manifest map[string]json.RawMessage
	if err := json.Unmarshal(data, &manifest); err != nil {
		t.Fatal(err)
	}
	manifest["futureExtension"] = json.RawMessage(`{"keep":"value"}`)
	manifest["overview"] = json.RawMessage(`{"legacyInformation":"keep"}`)
	data, err = json.Marshal(manifest)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatal(err)
	}
	_, err = store.SaveProjectConfigPatchInput(projectID, mediamcp.ProjectConfigPatchInput{
		Overview: &mediamcp.ProjectOverviewConfigPatch{CategoryDefaults: map[string]string{"image": "preset"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	data, err = os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(data, &manifest); err != nil {
		t.Fatal(err)
	}
	var future map[string]string
	var overview map[string]json.RawMessage
	if err := json.Unmarshal(manifest["futureExtension"], &future); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(manifest["overview"], &overview); err != nil {
		t.Fatal(err)
	}
	if future["keep"] != "value" || string(overview["legacyInformation"]) != `"keep"` {
		t.Fatalf("unknown fields lost: %s", data)
	}
}

func TestProjectStyleVersionsSurviveProjectConfigUpdates(t *testing.T) {
	store := newWorkspaceStateService(t, t.TempDir())
	projectID := "style-project"
	requireTestProject(t, store, projectID)
	for _, prompt := range []string{"hand drawn", "watercolor"} {
		_, err := store.SaveProjectConfigPatchInput(projectID, mediamcp.ProjectConfigPatchInput{
			Style: &mediamcp.ProjectStyleInput{Name: "style", Prompt: prompt},
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	_, err := store.SaveProjectConfigPatchInput(projectID, mediamcp.ProjectConfigPatchInput{
		Overview: &mediamcp.ProjectOverviewConfigPatch{CategoryDefaults: map[string]string{"image": "preset"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	config, err := store.LoadProjectConfig(projectID)
	if err != nil {
		t.Fatal(err)
	}
	if len(config.StyleVersions) != 2 {
		t.Fatalf("style versions = %d, want 2", len(config.StyleVersions))
	}
	for i, prompt := range []string{"hand drawn", "watercolor"} {
		var version struct {
			Prompt string `json:"prompt"`
		}
		if err := json.Unmarshal(config.StyleVersions[i], &version); err != nil || version.Prompt != prompt {
			t.Fatalf("style version %d = %s, err = %v", i, config.StyleVersions[i], err)
		}
	}
}

func TestDeleteProjectStylePreservesVersionContent(t *testing.T) {
	store := newWorkspaceStateService(t, t.TempDir())
	requireTestProject(t, store, "style-delete")
	created, err := store.SaveProjectConfigPatchInput("style-delete", mediamcp.ProjectConfigPatchInput{Style: &mediamcp.ProjectStyleInput{Name: "style", Prompt: "watercolor"}})
	if err != nil {
		t.Fatal(err)
	}
	var original map[string]json.RawMessage
	if err := json.Unmarshal(created.Config.StyleVersions[0], &original); err != nil {
		t.Fatal(err)
	}
	var version string
	if err := json.Unmarshal(original["version"], &version); err != nil {
		t.Fatal(err)
	}
	deleted, err := store.SaveProjectConfigPatchInput("style-delete", mediamcp.ProjectConfigPatchInput{DeleteStyleVersion: &version})
	if err != nil {
		t.Fatal(err)
	}
	var result map[string]json.RawMessage
	if err := json.Unmarshal(deleted.Config.StyleVersions[0], &result); err != nil {
		t.Fatal(err)
	}
	if string(result["deleted"]) != "true" || string(result["prompt"]) != string(original["prompt"]) {
		t.Fatalf("deleted version = %s", deleted.Config.StyleVersions[0])
	}
}

func TestProjectStyleReferencesAreValidatedBeforeWriting(t *testing.T) {
	store := newWorkspaceStateService(t, t.TempDir())
	projectID := "style-reference-project"
	requireTestProject(t, store, projectID)
	store.SetProjectStyleReferenceValidator(func(project, asset string) (mediamcp.ProjectStyleAssetReference, error) {
		if project != projectID || asset != "image-a" {
			return mediamcp.ProjectStyleAssetReference{}, fmt.Errorf("unknown asset")
		}
		return mediamcp.ProjectStyleAssetReference{AssetID: asset, RelativePath: "library/image.png", SHA256: "hash"}, nil
	})
	_, err := store.SaveProjectConfigPatchInput(projectID, mediamcp.ProjectConfigPatchInput{Style: &mediamcp.ProjectStyleInput{Name: "style", Prompt: "hand drawn", ReferenceAssetIDs: []string{"image-a", "image-a"}}})
	if err != nil {
		t.Fatal(err)
	}
	_, err = store.SaveProjectConfigPatchInput(projectID, mediamcp.ProjectConfigPatchInput{Style: &mediamcp.ProjectStyleInput{Name: "style", Prompt: "changed", ReferenceAssetIDs: []string{"missing"}}})
	if err == nil {
		t.Fatal("missing reference accepted")
	}
	config, err := store.LoadProjectConfig(projectID)
	if err != nil || len(config.StyleVersions) != 1 {
		t.Fatalf("style versions after failure = %v, %v", config.StyleVersions, err)
	}
	var version struct {
		ReferenceAssetIDs []string `json:"referenceAssetIds"`
	}
	if err := json.Unmarshal(config.StyleVersions[0], &version); err != nil || len(version.ReferenceAssetIDs) != 1 || version.ReferenceAssetIDs[0] != "image-a" {
		t.Fatalf("reference ids = %v, %v", version.ReferenceAssetIDs, err)
	}
}

func TestWorkspaceStateServiceProjectCover(t *testing.T) {
	store := newWorkspaceStateService(t, t.TempDir())
	if store.initErr != nil {
		t.Fatalf("initializing workspace store: %v", store.initErr)
	}
	projectID := "cover-project"
	projectDir := requireTestProject(t, store, projectID)

	cover := &mediamcp.ProjectCoverConfig{
		AssetID:      " asset-1 ",
		URL:          "/api/v1/projects/cover-project/media-assets/asset-1/content",
		RelativePath: " assets/asset-1/cover.png ",
	}
	result, err := store.SaveProjectConfigPatchInput(projectID, mediamcp.ProjectConfigPatchInput{Cover: cover})
	if err != nil {
		t.Fatalf("saving cover: %v", err)
	}
	if !result.Changed {
		t.Fatalf("result = %#v, want changed cover", result)
	}
	if result.Config.Cover == nil ||
		result.Config.Cover.AssetID != "asset-1" ||
		result.Config.Cover.RelativePath != "assets/asset-1/cover.png" {
		t.Fatalf("cover = %#v, want trimmed cover fields", result.Config.Cover)
	}

	// The cover must reach project.media.json, otherwise it is lost on export.
	data, err := os.ReadFile(filepath.Join(projectDir, "project.media.json"))
	if err != nil {
		t.Fatalf("reading project manifest: %v", err)
	}
	rawManifest := map[string]any{}
	if err := json.Unmarshal(data, &rawManifest); err != nil {
		t.Fatalf("decoding raw manifest: %v", err)
	}
	rawCover, ok := rawManifest["cover"].(map[string]any)
	if !ok || rawCover["assetId"] != "asset-1" || rawCover["relativePath"] != "assets/asset-1/cover.png" {
		t.Fatalf("cover = %#v, want cover persisted in manifest", rawManifest["cover"])
	}

	// A patch that does not mention cover must keep it: the manifest is rebuilt
	// from a fixed field list, so a missing mapping silently erases the cover.
	overview, err := store.SaveProjectConfigPatchInput(projectID, mediamcp.ProjectConfigPatchInput{
		Overview: &mediamcp.ProjectOverviewConfigPatch{CategoryDefaults: map[string]string{"extra": "preset"}},
	})
	if err != nil {
		t.Fatalf("patching overview: %v", err)
	}
	if overview.Config.Cover == nil || overview.Config.Cover.AssetID != "asset-1" {
		t.Fatalf("cover after overview patch = %#v, want preserved cover", overview.Config.Cover)
	}

	// Listing feeds the project grid, so the cover has to survive the DB path too.
	listed, err := store.ListProjectsByStatus("active")
	if err != nil {
		t.Fatalf("listing projects: %v", err)
	}
	var listedCover *mediamcp.ProjectCoverConfig
	for _, project := range listed.Projects {
		if project.ID == projectID {
			listedCover = project.Cover
		}
	}
	if listedCover == nil || listedCover.AssetID != "asset-1" {
		t.Fatalf("listed cover = %#v, want cover in project list", listedCover)
	}

	// An all-empty cover object clears the cover.
	cleared, err := store.SaveProjectConfigPatchInput(projectID, mediamcp.ProjectConfigPatchInput{
		Cover: &mediamcp.ProjectCoverConfig{},
	})
	if err != nil {
		t.Fatalf("clearing cover: %v", err)
	}
	if !cleared.Changed || cleared.Config.Cover != nil {
		t.Fatalf("cleared = %#v, want removed cover", cleared.Config.Cover)
	}
	reloaded, err := store.LoadProjectConfig(projectID)
	if err != nil {
		t.Fatalf("reloading config: %v", err)
	}
	if reloaded.Cover != nil {
		t.Fatalf("reloaded cover = %#v, want none", reloaded.Cover)
	}
}
