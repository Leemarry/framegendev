package generation

import (
	"context"
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"

	core "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

func TestCustomTypedReferencesResolveLocalAssetsAndKeepRoles(t *testing.T) {
	assets := newTestMediaAssets(t, filepath.Join(t.TempDir(), "settings.db"), t.TempDir())
	asset := savePNGReferenceAsset(t, assets, 32, 32)
	workflow := NewGenerationService(nil, nil, assets)
	task := GenerationTaskRecord{Kind: "video", Prompt: "test", ReferenceMedia: []core.ReferenceMedia{{Kind: core.KindImage, Role: core.ReferenceRoleFirstFrame, ReferenceName: "吴桂兰", URL: asset.URL}, {Kind: core.KindImage, Role: core.ReferenceRoleLastFrame, URL: asset.URL}}}
	route := core.ModelRoute{ID: "custom-test", Status: core.RouteStatusAvailable, Kind: core.KindVideo, Model: "video", SupportsReferenceURLs: true}
	request, err := workflow.generationRequestForTask(context.Background(), task, route)
	if err != nil {
		t.Fatal(err)
	}
	if len(request.ReferenceMedia) != 2 || !strings.HasPrefix(request.ReferenceMedia[0].URL, "data:image/png;base64,") || request.ReferenceMedia[0].ReferenceName != "吴桂兰" || request.ReferenceMedia[1].Role != core.ReferenceRoleLastFrame {
		t.Fatalf("local references or frame roles lost: %+v", request.ReferenceMedia)
	}
	task.ReferenceMedia[0].Kind = core.KindAudio
	if _, err := workflow.generationRequestForTask(context.Background(), task, route); err == nil {
		t.Fatal("mismatched local asset type accepted")
	}
}

func TestSameLegacyImageCanFillBothFrameSlots(t *testing.T) {
	assets := newTestMediaAssets(t, filepath.Join(t.TempDir(), "settings.db"), t.TempDir())
	asset := savePNGReferenceAsset(t, assets, 32, 32)
	workflow := NewGenerationService(nil, nil, assets)
	route := core.ModelRoute{ID: "custom-test", Kind: core.KindVideo, SupportsReferenceURLs: true}
	for _, test := range []struct {
		name string
		urls []string
		ids  []string
	}{
		{"same data URL", []string{"data:image/png;base64,YQ==", "data:image/png;base64,YQ=="}, nil},
		{"same asset URL", []string{asset.URL, asset.URL}, nil},
		{"same asset ID", nil, []string{asset.ID, asset.ID}},
	} {
		t.Run(test.name, func(t *testing.T) {
			request := generationMessageRequest{ReferenceURLs: test.urls, ReferenceAssetIDs: test.ids, Params: map[string]any{"videoMode": "startEndRequired"}}
			if !sameLegacyFrameReference(request) {
				t.Fatal("repeated positional frame not detected")
			}
			refs, err := workflow.resolveGenerationReferences(route, request)
			if err != nil || len(refs) != 2 || refs[0] != refs[1] {
				t.Fatalf("references = %v, err = %v", refs, err)
			}
		})
	}
	if sameLegacyFrameReference(generationMessageRequest{ReferenceURLs: []string{"x", "x"}}) {
		t.Fatal("generic duplicate references must retain existing deduplication")
	}
}

func TestSameLegacyFrameSlotsSurviveTaskReload(t *testing.T) {
	path := filepath.Join(t.TempDir(), "settings.db")
	tasks := newTestGenerationTaskService(t, path, nil)
	const frame = "https://example.com/frame.png"
	task := GenerationTaskRecord{ID: "same-frame-task", Kind: "video", Status: "submitted", ReferenceURLs: []string{frame, frame}, Params: map[string]any{"videoMode": "startEndRequired"}}
	if err := tasks.Upsert(task); err != nil {
		t.Fatal(err)
	}
	restored, found, err := newTestGenerationTaskService(t, path, nil).Get(task.ID)
	if err != nil || !found || len(restored.ReferenceURLs) != 2 || restored.ReferenceURLs[0] != frame || restored.ReferenceURLs[1] != frame {
		t.Fatalf("frame slots changed on reload: %+v, found=%v, err=%v", restored.ReferenceURLs, found, err)
	}
}

func TestCustomTypedReferenceRequestAndTaskRoundTrip(t *testing.T) {
	const fixture = `{"id":"typed-task","kind":"video","routeId":"custom-test","model":"test","prompt":"keep this prompt","status":"submitted","referenceUrls":["https://example.com/legacy.png"],"referenceMedia":[{"kind":"image","role":"firstFrame","referenceName":"吴桂兰","url":"https://example.com/first.png"},{"kind":"image","role":"lastFrame","url":"https://example.com/last.png"},{"kind":"audio","role":"reference","url":"https://example.com/audio.mp3"}],"params":{"aspectRatio":"16:9"}}`
	var payload GenerationMessageRequest
	if err := json.Unmarshal([]byte(fixture), &payload); err != nil {
		t.Fatal(err)
	}
	request := GenerationRequestFromMessage(payload, core.ModelRoute{Kind: core.KindVideo}, payload.ReferenceURLs)
	if len(request.ReferenceMedia) != 3 || request.ReferenceMedia[1].Role != core.ReferenceRoleLastFrame {
		t.Fatalf("typed inputs lost at API conversion: %+v", request.ReferenceMedia)
	}
	var task GenerationTaskRecord
	if err := json.Unmarshal([]byte(fixture), &task); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "settings.db")
	service := newTestGenerationTaskService(t, path, nil)
	if err := service.Upsert(task); err != nil {
		t.Fatal(err)
	}
	restarted := newTestGenerationTaskService(t, path, nil)
	restored, found, err := restarted.Get(task.ID)
	if err != nil || !found {
		t.Fatalf("missing stored task: %v", err)
	}
	raw, _ := json.Marshal(restored)
	var fields map[string]any
	_ = json.Unmarshal(raw, &fields)
	refs, _ := fields["referenceMedia"].([]any)
	if len(refs) != 3 {
		t.Fatalf("typed inputs lost across restart: %s", raw)
	}
	if restored.ReferenceMedia[0].ReferenceName != "吴桂兰" {
		t.Fatalf("reference name lost across restart: %+v", restored.ReferenceMedia)
	}
	if restored.Prompt != "keep this prompt" || len(restored.ReferenceURLs) != 1 || restored.Params["aspectRatio"] != "16:9" {
		t.Fatal("legacy fields changed")
	}
}

func TestCustomLegacyTaskWithoutTypedReferencesStillLoads(t *testing.T) {
	path := filepath.Join(t.TempDir(), "settings.db")
	service := newTestGenerationTaskService(t, path, nil)
	var task GenerationTaskRecord
	if err := json.Unmarshal([]byte(`{"id":"legacy-task","kind":"video","prompt":"original","referenceUrls":["https://example.com/old.png"],"status":"submitted","params":{"duration":5}}`), &task); err != nil {
		t.Fatal(err)
	}
	if err := service.Upsert(task); err != nil {
		t.Fatal(err)
	}
	restored, found, err := newTestGenerationTaskService(t, path, nil).Get(task.ID)
	if err != nil || !found {
		t.Fatal(err)
	}
	if restored.Prompt != "original" || len(restored.ReferenceURLs) != 1 || restored.Params["duration"] != float64(5) {
		t.Fatalf("legacy task changed: %+v", restored)
	}
	raw, _ := json.Marshal(restored)
	var fields map[string]any
	_ = json.Unmarshal(raw, &fields)
	if refs, ok := fields["referenceMedia"].([]any); ok && len(refs) > 0 {
		t.Fatal("legacy task gained invented references")
	}
}
