package generation

import (
	"context"
	"path/filepath"
	"testing"

	core "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/custom"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/settings"
)

func TestScriptTaskKeepsCredentialFreeOriginalConfigurationAfterUpdate(t *testing.T) {
	path := filepath.Join(t.TempDir(), "settings.db")
	store, err := repository.NewAppSettingRepository(path)
	if err != nil {
		t.Fatal(err)
	}
	svc := settings.NewSettingsWithStores(repository.NewAPIKeyStore(path), nil, store)
	d := custom.Definition{SchemaVersion: 2, ID: "relay", Name: "Relay", BaseURL: "https://old.example/v1", Enabled: true,
		Models: []custom.Model{{ID: "clip", Name: "Clip", Kind: core.KindVideo, Protocol: custom.ScriptedHTTP, Capabilities: &custom.Capabilities{Output: []core.Kind{core.KindVideo}}, Script: &custom.ScriptConfig{Version: 1, Source: "function submit() { return {method:'POST',path:'/old',body:{}} }"}}}}
	key := "private-key"
	item, err := svc.SaveCustomProvider(context.Background(), "", settings.CustomProviderMutation{Definition: d, APIKey: &key})
	if err != nil {
		t.Fatal(err)
	}
	tasks := newTestGenerationTaskService(t, path, nil)
	workflow := NewGenerationService(svc, tasks, nil)
	route, err := workflow.resolveGenerationRoute(GenerationMessageRequest{RouteID: d.RouteID(d.Models[0])})
	if err != nil {
		t.Fatal(err)
	}
	originalSource := taskScriptSource(route)
	task := GenerationTaskFromMessage(GenerationMessageRequest{Kind: "video", RouteID: route.ID, Prompt: "scene"}, route, GenerationMessageResponse{ID: "task-1", Status: "submitted"})
	if task.ProviderConfigVersion == "" || task.ProviderConfigSnapshotJSON == "" {
		t.Fatalf("script snapshot not recorded: %+v", task)
	}
	if err := tasks.Upsert(task); err != nil {
		t.Fatal(err)
	}
	d.BaseURL = "https://new.example/v1"
	d.Models[0].Script.Source = "function submit() { return {method:'POST',path:'/new',body:{}} }"
	if _, err := svc.SaveCustomProvider(context.Background(), d.ID, settings.CustomProviderMutation{Definition: d, Revision: item.Revision}); err != nil {
		t.Fatal(err)
	}
	stored, found, err := tasks.Get(task.ID)
	if err != nil || !found {
		t.Fatalf("task lost: found=%v err=%v", found, err)
	}
	oldRoute, err := workflow.routeForStoredGenerationTask(stored.ProviderTaskID, stored, true)
	if err != nil {
		t.Fatal(err)
	}
	p, ok := oldRoute.RuntimeProvider.(*custom.AsyncMediaProvider)
	if !ok || p.Definition.BaseURL != "https://old.example/v1" || p.Model.Script == nil || p.Model.Script.Source != originalSource {
		t.Fatalf("old script replaced: provider=%+v", oldRoute.RuntimeProvider)
	}
}

func TestVideoTaskKeepsCredentialFreeOriginalConfigurationAfterUpdate(t *testing.T) {
	path := filepath.Join(t.TempDir(), "settings.db")
	store, err := repository.NewAppSettingRepository(path)
	if err != nil {
		t.Fatal(err)
	}
	svc := settings.NewSettingsWithStores(repository.NewAPIKeyStore(path), nil, store)
	d := custom.Definition{SchemaVersion: 1, ID: "relay-video", Name: "Relay Video", BaseURL: "https://old.example/v1", Enabled: true,
		Models: []custom.Model{{ID: "video-1", Name: "Video", Kind: core.KindVideo, Protocol: custom.Videos, Generation: true, PollPath: "/old-tasks/{id}", ContentPath: "/old-content/{id}"}}}
	key := "private-key"
	item, err := svc.SaveCustomProvider(context.Background(), "", settings.CustomProviderMutation{Definition: d, APIKey: &key})
	if err != nil {
		t.Fatal(err)
	}
	tasks := newTestGenerationTaskService(t, path, nil)
	workflow := NewGenerationService(svc, tasks, nil)
	route, err := workflow.resolveGenerationRoute(GenerationMessageRequest{RouteID: d.RouteID(d.Models[0])})
	if err != nil {
		t.Fatal(err)
	}
	task := GenerationTaskFromMessage(GenerationMessageRequest{Kind: "video", RouteID: route.ID, Prompt: "scene"}, route, GenerationMessageResponse{ID: "task-1", Status: "submitted"})
	if task.ProviderConfigVersion == "" || task.ProviderConfigSnapshotJSON == "" {
		t.Fatalf("video snapshot not recorded: %+v", task)
	}
	if err := tasks.Upsert(task); err != nil {
		t.Fatal(err)
	}
	d.BaseURL = "https://new.example/v1"
	d.Models[0].PollPath = "/new-tasks/{id}"
	d.Models[0].ContentPath = "/new-content/{id}"
	if _, err := svc.SaveCustomProvider(context.Background(), d.ID, settings.CustomProviderMutation{Definition: d, Revision: item.Revision}); err != nil {
		t.Fatal(err)
	}
	stored, found, err := tasks.Get(task.ID)
	if err != nil || !found {
		t.Fatalf("task lost: found=%v err=%v", found, err)
	}
	oldRoute, err := workflow.routeForStoredGenerationTask(stored.ProviderTaskID, stored, true)
	if err != nil {
		t.Fatal(err)
	}
	p, ok := oldRoute.RuntimeProvider.(*custom.AsyncMediaProvider)
	if !ok || p.Definition.BaseURL != "https://old.example/v1" || p.Model.PollPath != "/old-tasks/{id}" || p.Model.ContentPath != "/old-content/{id}" {
		t.Fatalf("original video configuration replaced: provider=%+v", oldRoute.RuntimeProvider)
	}
}

func taskScriptSource(route core.ModelRoute) string {
	return route.RuntimeProvider.(*custom.AsyncMediaProvider).Model.Script.Source
}
