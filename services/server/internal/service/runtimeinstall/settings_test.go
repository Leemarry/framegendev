package runtimeinstall

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type memoryStore struct {
	values map[string]string
}

func newMemoryStore() *memoryStore {
	return &memoryStore{values: map[string]string{}}
}

func (store *memoryStore) GetAppSetting(key string) (string, bool, error) {
	value, ok := store.values[key]
	return value, ok, nil
}

func (store *memoryStore) SetAppSetting(key string, value string) error {
	store.values[key] = strings.TrimSpace(value)
	return nil
}

func (store *memoryStore) ClearAppSetting(key string) error {
	delete(store.values, key)
	return nil
}

type fixedActivity struct {
	activity Activity
	err      error
}

func (provider fixedActivity) RuntimeActivity(context.Context) (Activity, error) {
	return provider.activity, provider.err
}

func newTestService(t *testing.T) (*Service, *memoryStore, string) {
	t.Helper()
	root := t.TempDir()
	store := newMemoryStore()
	return NewService(store, root), store, root
}

func TestDefaultSourceSettingsMatchSchema(t *testing.T) {
	service, _, _ := newTestService(t)
	settings, err := service.GetSourceSettings(context.Background())
	if err != nil {
		t.Fatalf("GetSourceSettings: %v", err)
	}
	if settings.SchemaVersion != 3 {
		t.Fatalf("schemaVersion = %d, want 3", settings.SchemaVersion)
	}
	if settings.ActiveProfile != "cn" {
		t.Fatalf("activeProfile = %q, want cn", settings.ActiveProfile)
	}
	if !settings.OfficialFallback {
		t.Fatal("officialFallback = false, want true")
	}
	if len(settings.Profiles) != 2 || settings.Profiles[0].Label != "国内镜像" || settings.Profiles[1].Label != "官方源" {
		t.Fatalf("profiles = %#v", settings.Profiles)
	}
	wantSections := []string{"comfyui", "hyperframes", "playwright-mcp", "runtime"}
	if len(settings.Sections) != len(wantSections) {
		t.Fatalf("sections = %d, want %d", len(settings.Sections), len(wantSections))
	}
	for index, id := range wantSections {
		if settings.Sections[index].ID != id {
			t.Fatalf("sections[%d].id = %q, want %q", index, settings.Sections[index].ID, id)
		}
		for _, profile := range settings.Profiles {
			values, ok := settings.Sections[index].ProfileValues[profile.ID]
			if !ok {
				t.Fatalf("section %s missing profile %s", id, profile.ID)
			}
			if id == "comfyui" && len(values["repositoryUrls"].([]string)) == 0 {
				t.Fatalf("section %s profile %s repositoryUrls is empty", id, profile.ID)
			}
		}
	}
}

func TestSaveSourceSectionPersistsOnlySelectedProfile(t *testing.T) {
	service, store, _ := newTestService(t)
	section, err := service.SaveSourceSection(context.Background(), "comfyui", "official", map[string]interface{}{
		"repositoryUrls":  []string{"https://mirror.example/ComfyUI.git", ""},
		"pythonIndexUrls": []string{"https://mirror.example/simple"},
	})
	if err != nil {
		t.Fatalf("SaveSourceSection: %v", err)
	}
	if got := section.ProfileValues["official"]["repositoryUrls"]; len(got.([]string)) != 1 || got.([]string)[0] != "https://mirror.example/ComfyUI.git" {
		t.Fatalf("official repositoryUrls = %#v", got)
	}
	if got := section.ProfileValues["official"]["pythonIndexUrls"].([]string); len(got) != 1 || got[0] != "https://mirror.example/simple" {
		t.Fatalf("official pythonIndexUrls = %#v", got)
	}
	if _, ok := store.values[sourceSettingsSettingKey]; !ok {
		t.Fatal("source settings were not persisted")
	}

	reloaded, err := service.GetSourceSettings(context.Background())
	if err != nil {
		t.Fatalf("GetSourceSettings: %v", err)
	}
	comfy := reloaded.Sections[0]
	if got := comfy.ProfileValues["cn"]["repositoryUrls"].([]string); len(got) != 1 || got[0] != "https://github.com/comfyanonymous/ComfyUI.git" {
		t.Fatalf("cn repositoryUrls changed: %#v", got)
	}
	if got := comfy.ProfileValues["official"]["repositoryUrls"].([]string); len(got) != 1 || got[0] != "https://mirror.example/ComfyUI.git" {
		t.Fatalf("official repositoryUrls not persisted: %#v", got)
	}
}

func TestSaveSourceSectionRejectsInvalidInput(t *testing.T) {
	service, _, _ := newTestService(t)
	cases := []struct {
		name      string
		sectionID string
		profileID string
		values    map[string]interface{}
		want      error
	}{
		{
			name:      "unknown section",
			sectionID: "unknown",
			profileID: "cn",
			values:    map[string]interface{}{},
			want:      ErrSectionNotFound,
		},
		{
			name:      "unknown profile",
			sectionID: "comfyui",
			profileID: "unknown",
			values:    map[string]interface{}{},
			want:      ErrProfileNotFound,
		},
		{
			name:      "unknown field",
			sectionID: "comfyui",
			profileID: "cn",
			values:    map[string]interface{}{"notAField": "x"},
			want:      ErrFieldInvalid,
		},
		{
			name:      "wrong value type",
			sectionID: "comfyui",
			profileID: "cn",
			values:    map[string]interface{}{"repositoryUrls": "https://example.com"},
			want:      ErrFieldInvalid,
		},
		{
			name:      "required field empty",
			sectionID: "comfyui",
			profileID: "cn",
			values:    map[string]interface{}{"repositoryUrls": []string{" "}},
			want:      ErrFieldInvalid,
		},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			_, err := service.SaveSourceSection(context.Background(), testCase.sectionID, testCase.profileID, testCase.values)
			if !errors.Is(err, testCase.want) {
				t.Fatalf("error = %v, want %v", err, testCase.want)
			}
		})
	}
}

func TestSourceProfileFallbackAndReset(t *testing.T) {
	service, store, _ := newTestService(t)
	settings, err := service.SetActiveProfile(context.Background(), "official")
	if err != nil {
		t.Fatalf("SetActiveProfile: %v", err)
	}
	if settings.ActiveProfile != "official" {
		t.Fatalf("activeProfile = %q, want official", settings.ActiveProfile)
	}
	settings, err = service.SetOfficialFallback(context.Background(), false)
	if err != nil {
		t.Fatalf("SetOfficialFallback: %v", err)
	}
	if settings.OfficialFallback {
		t.Fatal("officialFallback = true, want false")
	}
	reset, err := service.ResetSourceSettings(context.Background())
	if err != nil {
		t.Fatalf("ResetSourceSettings: %v", err)
	}
	if reset.ActiveProfile != "cn" || !reset.OfficialFallback {
		t.Fatalf("reset settings = %#v", reset)
	}
	if _, ok := store.values[sourceSettingsSettingKey]; ok {
		t.Fatal("reset did not clear the persisted source settings")
	}
}

func TestWorkspaceDefaultsCustomPathAndReset(t *testing.T) {
	service, _, root := newTestService(t)
	initial, err := service.GetWorkspace(context.Background())
	if err != nil {
		t.Fatalf("GetWorkspace: %v", err)
	}
	if initial.Path != root || initial.Custom || !initial.CanChange {
		t.Fatalf("initial workspace = %#v", initial)
	}

	customPath := filepath.Join(root, "nested", "runtime")
	updated, err := service.SetWorkspace(context.Background(), customPath)
	if err != nil {
		t.Fatalf("SetWorkspace: %v", err)
	}
	if !updated.Custom || updated.Path != customPath {
		t.Fatalf("updated workspace = %#v", updated)
	}
	if info, err := os.Stat(customPath); err != nil || !info.IsDir() {
		t.Fatalf("custom workspace was not created: %v", err)
	}

	reloaded, err := service.GetWorkspace(context.Background())
	if err != nil {
		t.Fatalf("GetWorkspace after save: %v", err)
	}
	if !reloaded.Custom || reloaded.Path != customPath {
		t.Fatalf("reloaded workspace = %#v", reloaded)
	}

	reset, err := service.ResetWorkspace(context.Background())
	if err != nil {
		t.Fatalf("ResetWorkspace: %v", err)
	}
	if reset.Custom || reset.Path != root {
		t.Fatalf("reset workspace = %#v", reset)
	}
}

func TestWorkspaceRejectsFilePathAndEmptyPath(t *testing.T) {
	service, _, root := newTestService(t)
	filePath := filepath.Join(root, "not-a-directory")
	if err := os.WriteFile(filePath, []byte("x"), 0o600); err != nil {
		t.Fatalf("writing fixture: %v", err)
	}
	if _, err := service.SetWorkspace(context.Background(), filePath); !errors.Is(err, ErrWorkspacePathInvalid) {
		t.Fatalf("SetWorkspace(file) error = %v, want ErrWorkspacePathInvalid", err)
	}
	if _, err := service.SetWorkspace(context.Background(), "  "); !errors.Is(err, ErrWorkspacePathInvalid) {
		t.Fatalf("SetWorkspace(empty) error = %v, want ErrWorkspacePathInvalid", err)
	}
}

func TestWorkspaceLockedByRuntimeActivity(t *testing.T) {
	service, _, root := newTestService(t)
	service.SetActivityProvider(fixedActivity{activity: Activity{InstalledProjects: 1}})
	workspace, err := service.GetWorkspace(context.Background())
	if err != nil {
		t.Fatalf("GetWorkspace: %v", err)
	}
	if workspace.CanChange || workspace.BlockReasonCode != "runtime_projects_installed" {
		t.Fatalf("workspace = %#v", workspace)
	}
	if _, err := service.SetWorkspace(context.Background(), filepath.Join(root, "other")); !errors.Is(err, ErrWorkspaceLocked) {
		t.Fatalf("SetWorkspace error = %v, want ErrWorkspaceLocked", err)
	}
	if _, err := service.ResetWorkspace(context.Background()); !errors.Is(err, ErrWorkspaceLocked) {
		t.Fatalf("ResetWorkspace error = %v, want ErrWorkspaceLocked", err)
	}

	service.SetActivityProvider(fixedActivity{activity: Activity{ActiveOperations: 1, InstalledProjects: 1}})
	workspace, err = service.GetWorkspace(context.Background())
	if err != nil {
		t.Fatalf("GetWorkspace: %v", err)
	}
	if workspace.BlockReasonCode != "runtime_operation_active" {
		t.Fatalf("blockReasonCode = %q, want runtime_operation_active", workspace.BlockReasonCode)
	}
}

func TestCorruptSourceSettingsFailLoudly(t *testing.T) {
	service, store, _ := newTestService(t)
	store.values[sourceSettingsSettingKey] = "{not json"
	if _, err := service.GetSourceSettings(context.Background()); !errors.Is(err, ErrInvalidSourceSettings) {
		t.Fatalf("GetSourceSettings error = %v, want ErrInvalidSourceSettings", err)
	}
}

func TestMissingStoreFailsLoudly(t *testing.T) {
	service := NewService(nil, "runtime")
	if _, err := service.GetSourceSettings(context.Background()); !errors.Is(err, ErrStoreUnavailable) {
		t.Fatalf("GetSourceSettings error = %v, want ErrStoreUnavailable", err)
	}
	if _, err := service.GetWorkspace(context.Background()); !errors.Is(err, ErrStoreUnavailable) {
		t.Fatalf("GetWorkspace error = %v, want ErrStoreUnavailable", err)
	}
}
