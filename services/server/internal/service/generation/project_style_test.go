package generation

import (
	"context"
	"encoding/json"
	"fmt"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	core "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/http/dto"
)

type styleTestResolver struct {
	config  mediamcp.ProjectConfig
	reads   atomic.Int32
	changed *mediamcp.ProjectConfig
}

func TestProjectStyleReferenceIsAdditiveAndChecksCapability(t *testing.T) {
	assets := newTestMediaAssets(t, filepath.Join(t.TempDir(), "assets.db"), t.TempDir())
	object := savePNGReferenceAsset(t, assets, 32, 32)
	style := savePNGReferenceAsset(t, assets, 64, 64)
	workflow := NewGenerationService(nil, nil, assets)
	request := GenerationMessageRequest{Kind: "image", ReferenceAssetIDs: []string{object.ID}, ProjectStyle: &dto.GenerationProjectStyleSelection{Mode: "resolved", UseReference: true, Snapshot: &dto.GenerationProjectStyleSnapshot{Version: "v1", Prompt: "hand drawn", ReferenceAssetIDs: []string{style.ID}}}}
	route := core.ModelRoute{Kind: core.KindImage, SupportsReferenceURLs: true}
	if err := workflow.addProjectStyleReferences(&request, route); err != nil {
		t.Fatal(err)
	}
	if len(request.ReferenceAssetIDs) != 2 || request.ReferenceAssetIDs[0] != object.ID || request.ReferenceAssetIDs[1] != style.ID {
		t.Fatalf("object and style references = %v", request.ReferenceAssetIDs)
	}
	if instruction := workflow.projectStyleReferenceInstruction(request); !strings.Contains(instruction, "第2张参考图") {
		t.Fatalf("style reference instruction = %q", instruction)
	}
	resolved, err := workflow.resolveGenerationReferences(route, request)
	if err != nil || len(resolved) != 2 {
		t.Fatalf("resolved references = %d, %v", len(resolved), err)
	}
	route.ReferenceCapability = "unknown"
	if err := workflow.addProjectStyleReferences(&request, route); err == nil {
		t.Fatal("unverified route accepted style reference")
	}
	request.ProjectStyle.Snapshot.ReferenceAssetIDs = []string{"missing"}
	route.ReferenceCapability = "supported"
	if err := workflow.addProjectStyleReferences(&request, route); err == nil {
		t.Fatal("missing style reference accepted")
	}
}

func (resolver *styleTestResolver) RequireWorkspaceDocument(string, string) (mediamcp.WorkspaceDocument, error) {
	return mediamcp.WorkspaceDocument{}, fmt.Errorf("not available")
}

func (resolver *styleTestResolver) LoadProjectConfig(string) (mediamcp.ProjectConfig, error) {
	if resolver.reads.Add(1) > 1 && resolver.changed != nil {
		return *resolver.changed, nil
	}
	return resolver.config, nil
}

func TestProjectStyleResolutionAndTaskPersistence(t *testing.T) {
	resolver := &styleTestResolver{config: mediamcp.ProjectConfig{StyleVersions: []json.RawMessage{
		json.RawMessage(`{"version":"v1","name":"first","prompt":"hand drawn"}`),
		json.RawMessage(`{"version":"v2","name":"second","prompt":"watercolor"}`),
	}}}
	workflow := NewGenerationService(nil, nil, nil)
	workflow.SetDocumentResolver(resolver)
	request := GenerationMessageRequest{Kind: "image", ProjectID: "project", Prompt: "character", ProjectStyle: &dto.GenerationProjectStyleSelection{Mode: "current"}}
	if err := workflow.freezeProjectStyle(&request); err != nil {
		t.Fatal(err)
	}
	if request.ProjectStyle.Snapshot.Version != "v2" || applyProjectStyle(request.Prompt, request.ProjectStyle) != "character\n\nwatercolor" {
		t.Fatalf("resolved style = %+v", request.ProjectStyle)
	}
	resolver.config.StyleVersions = append(resolver.config.StyleVersions, json.RawMessage(`{"version":"v3","prompt":"changed"}`))
	if err := workflow.freezeProjectStyle(&request); err != nil || request.ProjectStyle.Snapshot.Version != "v2" {
		t.Fatalf("frozen style changed: %+v, %v", request.ProjectStyle, err)
	}
	dbPath := filepath.Join(t.TempDir(), "tasks.db")
	store := newTestGenerationTaskService(t, dbPath, nil)
	task := GenerationTaskRecord{ID: "style-task", Kind: "image", RouteID: "route", Prompt: "character\n\nwatercolor", ProjectStyle: request.ProjectStyle, Status: "completed"}
	if err := store.Upsert(task); err != nil {
		t.Fatal(err)
	}
	restarted := newTestGenerationTaskService(t, dbPath, nil)
	got, found, err := restarted.Get(task.ID)
	if err != nil || !found || got.ProjectStyle == nil || got.ProjectStyle.Snapshot.Version != "v2" {
		t.Fatalf("persisted style = %+v, found=%v err=%v", got.ProjectStyle, found, err)
	}
	got.ProjectStyle = nil
	if err := restarted.Upsert(got); err != nil {
		t.Fatal(err)
	}
	got, found, err = restarted.Get(task.ID)
	if err != nil || !found || got.ProjectStyle == nil || got.ProjectStyle.Snapshot.Version != "v2" {
		t.Fatalf("task update lost immutable style = %+v, found=%v err=%v", got.ProjectStyle, found, err)
	}
}

func TestDeletedProjectStyleDoesNotChangeFrozenSnapshot(t *testing.T) {
	resolver := &styleTestResolver{config: mediamcp.ProjectConfig{StyleVersions: []json.RawMessage{
		json.RawMessage(`{"version":"v1","prompt":"old"}`),
		json.RawMessage(`{"version":"v2","prompt":"deleted","deleted":true}`),
	}}}
	workflow := NewGenerationService(nil, nil, nil)
	workflow.SetDocumentResolver(resolver)
	current := GenerationMessageRequest{Kind: "image", ProjectID: "project", ProjectStyle: &dto.GenerationProjectStyleSelection{Mode: "current"}}
	if err := workflow.freezeProjectStyle(&current); err != nil || current.ProjectStyle.Snapshot == nil || current.ProjectStyle.Snapshot.Version != "v1" {
		t.Fatalf("current style = %+v, err=%v", current.ProjectStyle, err)
	}
	frozen := GenerationMessageRequest{Kind: "image", ProjectStyle: &dto.GenerationProjectStyleSelection{Mode: "resolved", Snapshot: &dto.GenerationProjectStyleSnapshot{Version: "v2", Prompt: "deleted"}}}
	if err := workflow.freezeProjectStyle(&frozen); err != nil || frozen.ProjectStyle.Snapshot.Prompt != "deleted" {
		t.Fatalf("frozen style = %+v, err=%v", frozen.ProjectStyle, err)
	}
}

func TestProjectStyleBatchFreezesCurrentOnce(t *testing.T) {
	workflow, tasks := newGenerationBatchTestWorkflow(t)
	resolver := &styleTestResolver{config: mediamcp.ProjectConfig{StyleVersions: []json.RawMessage{json.RawMessage(`{"version":"v1","name":"style","prompt":"hand drawn"}`)}}}
	resolver.changed = &mediamcp.ProjectConfig{StyleVersions: []json.RawMessage{json.RawMessage(`{"version":"v2","name":"changed","prompt":"different"}`)}}
	workflow.SetDocumentResolver(resolver)
	items := make([]GenerationBatchItemRequest, 13)
	for i := range items {
		request := generationBatchImageRequest(fmt.Sprintf("subject %d", i))
		request.ProjectStyle = &dto.GenerationProjectStyleSelection{Mode: "current"}
		items[i] = GenerationBatchItemRequest{ID: fmt.Sprintf("item-%d", i), Request: request}
	}
	response, _, err := workflow.CreateGenerationBatch(context.Background(), GenerationBatchRequest{Kind: "image", ProjectID: "project-batch", Items: items})
	if err != nil {
		t.Fatal(err)
	}
	waitForGenerationBatchSettled(t, workflow, response.ID)
	got, err := tasks.ListByBatch(response.ID)
	if err != nil || len(got) != len(items) {
		t.Fatalf("tasks = %d, err=%v", len(got), err)
	}
	for _, task := range got {
		if task.ProjectStyle == nil || task.ProjectStyle.Snapshot == nil || task.ProjectStyle.Snapshot.Version != "v1" {
			t.Fatalf("task snapshot = %+v", task.ProjectStyle)
		}
		if task.ProjectStyleBasePrompt == nil || !strings.HasPrefix(*task.ProjectStyleBasePrompt, "subject ") || task.Prompt != *task.ProjectStyleBasePrompt+"\n\nhand drawn" {
			t.Fatalf("style application = %+v", task)
		}
	}
}
