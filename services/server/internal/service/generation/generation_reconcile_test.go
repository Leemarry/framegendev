package generation

import (
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"path/filepath"
	"testing"

	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/settings"
)

type reconcileOnlyVideoProvider struct {
	getID         string
	generateCalls int
	response      coregeneration.Response
	err           error
}

func (provider *reconcileOnlyVideoProvider) Name() string {
	return "reconcile-only-video"
}

func (provider *reconcileOnlyVideoProvider) Generate(context.Context, coregeneration.Request) (coregeneration.Response, error) {
	provider.generateCalls++
	return coregeneration.Response{}, errors.New("Generate must not be called during reconcile")
}

func (provider *reconcileOnlyVideoProvider) Get(_ context.Context, id string) (coregeneration.Response, error) {
	provider.getID = id
	return provider.response, provider.err
}

func TestReconcileGenerationTaskPullsExistingProviderTaskWithoutGenerating(t *testing.T) {
	path := filepath.Join(t.TempDir(), "settings.db")
	tasks := newTestGenerationTaskService(t, path, nil)
	settingsSvc := settings.NewSettings(&generationTestAPIKeyStore{
		values: map[string]string{coregeneration.ProviderDMX: "sk-video"},
	})
	provider := &reconcileOnlyVideoProvider{
		response: coregeneration.Response{
			ID:     "dmx.seedance-2.0-fast:cgt-reconcile",
			Status: "completed",
			Assets: []coregeneration.Asset{{
				Kind:     coregeneration.KindVideo,
				Base64:   base64.StdEncoding.EncodeToString([]byte("reconciled-video")),
				MIMEType: "video/mp4",
			}},
		},
	}
	workflow := NewGenerationService(settingsSvc, tasks, newTestMediaAssets(t, path, t.TempDir()))
	workflow.generationProviderFactory = func(route coregeneration.ModelRoute) (coregeneration.Provider, error) {
		if route.ID != coregeneration.RouteDMXSeedance20Fast {
			t.Fatalf("route = %q, want seedance video route", route.ID)
		}
		return provider, nil
	}

	task := GenerationTaskRecord{
		ID:             "generation-reconcile",
		ProviderTaskID: "dmx.seedance-2.0-fast:cgt-reconcile",
		Kind:           string(coregeneration.KindVideo),
		RouteID:        coregeneration.RouteDMXSeedance20Fast,
		FamilyID:       coregeneration.FamilySeedance,
		VersionID:      coregeneration.VersionSeedance20Fast,
		Provider:       coregeneration.ProviderDMX,
		ModelID:        coregeneration.ModelJimengSeedance2Fast,
		Model:          "doubao-seedance-2-0-fast-260128",
		Prompt:         "make a video",
		Status:         "running",
		Message:        "视频生成任务正在服务器上运行。",
	}
	if err := tasks.Upsert(task); err != nil {
		t.Fatalf("Upsert() error = %v", err)
	}

	response, status, err := workflow.ReconcileGenerationTask(context.Background(), task.ID, coregeneration.RouteDMXSeedance20Fast)
	if err != nil || status != http.StatusOK {
		t.Fatalf("ReconcileGenerationTask() status = %d error = %v", status, err)
	}
	if provider.generateCalls != 0 {
		t.Fatalf("Generate() called %d times, want 0", provider.generateCalls)
	}
	if provider.getID != task.ProviderTaskID {
		t.Fatalf("provider get id = %q, want %q", provider.getID, task.ProviderTaskID)
	}
	if response.ID != task.ID || response.Status != "completed" || len(response.Assets) != 1 {
		t.Fatalf("response = %+v, want completed local task with one asset", response)
	}
	if response.Assets[0].AssetID == "" {
		t.Fatalf("response asset = %+v, want cached media asset", response.Assets[0])
	}
	stored, found, err := tasks.Get(task.ID)
	if err != nil || !found {
		t.Fatalf("Get() found=%v error = %v", found, err)
	}
	if stored.Status != "completed" || stored.ProviderTaskID != task.ProviderTaskID {
		t.Fatalf("stored task = %+v, want completed task with original provider id", stored)
	}
}

func TestCountActiveByProviderIncludesTimeoutAndExcludesCompleted(t *testing.T) {
	tasks := newTestGenerationTaskService(t, filepath.Join(t.TempDir(), "settings.db"), nil)
	for _, task := range []GenerationTaskRecord{
		{ID: "active-running", Provider: "custom-test", Kind: "video", Status: "running"},
		{ID: "active-timeout", Provider: "custom-test", Kind: "video", Status: "timeout"},
		{ID: "finished", Provider: "custom-test", Kind: "video", Status: "completed"},
		{ID: "other-provider", Provider: "custom-other", Kind: "video", Status: "running"},
	} {
		if err := tasks.Upsert(task); err != nil {
			t.Fatalf("Upsert(%s) error = %v", task.ID, err)
		}
	}

	count, err := tasks.CountActiveByProvider("custom-test")
	if err != nil {
		t.Fatalf("CountActiveByProvider() error = %v", err)
	}
	if count != 2 {
		t.Fatalf("CountActiveByProvider() = %d, want 2", count)
	}
}
