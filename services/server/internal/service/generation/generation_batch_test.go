package generation

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/settings"
	"github.com/mediago-dev/mediago-drama/services/server/internal/testutil"
)

func TestCreateGenerationBatchAcceptsImmediatelyWithoutTaskIDs(t *testing.T) {
	workflow, _ := newGenerationBatchTestWorkflow(t)

	response, status, err := workflow.CreateGenerationBatch(context.Background(), GenerationBatchRequest{
		Kind:              string(coregeneration.KindImage),
		ConversationID:    "project-batch-image",
		ConversationTitle: "Batch project · 图片",
		ProjectID:         "project-batch",
		ScopeID:           "agent",
		Items: []GenerationBatchItemRequest{
			{ID: "scene-b", Request: generationBatchImageRequest("second prompt")},
			{ID: "scene-a", Request: generationBatchImageRequest("first prompt")},
		},
	})
	if err != nil || status != http.StatusOK {
		t.Fatalf("CreateGenerationBatch() status = %d error = %v", status, err)
	}
	/*
	 * 受理阶段不产出任何 taskId：此时既没优化也没提交，若在这里回填 id，
	 * 前端就会拿着一个还不存在的任务去做轮询。
	 */
	if response.Status != generationBatchStatusQueued || response.Total != 2 || response.Accepted != 2 || response.Failed != 0 {
		t.Fatalf("response = %+v, want two queued items", response)
	}
	if len(response.Items) != 2 || response.Items[0].ID != "scene-b" || response.Items[1].ID != "scene-a" {
		t.Fatalf("items = %+v, want input order", response.Items)
	}
	for index, item := range response.Items {
		if item.Status != generationBatchItemQueued || item.TaskID != "" {
			t.Fatalf("item[%d] = %+v, want queued without task id", index, item)
		}
	}
}

func TestGenerationBatchRunnerPersistsOrderedChildTasks(t *testing.T) {
	workflow, store := newGenerationBatchTestWorkflow(t)

	response, status, err := workflow.CreateGenerationBatch(context.Background(), GenerationBatchRequest{
		Kind:              string(coregeneration.KindImage),
		ConversationID:    "project-batch-image",
		ConversationTitle: "Batch project · 图片",
		ProjectID:         "project-batch",
		ScopeID:           "agent",
		Items: []GenerationBatchItemRequest{
			{ID: "scene-b", Request: generationBatchImageRequest("second prompt")},
			{ID: "scene-a", Request: generationBatchImageRequest("first prompt")},
		},
	})
	if err != nil || status != http.StatusOK {
		t.Fatalf("CreateGenerationBatch() status = %d error = %v", status, err)
	}
	settled := waitForGenerationBatchSettled(t, workflow, response.ID)
	if settled.Total != 2 || settled.Queued != 0 || settled.Active != 0 {
		t.Fatalf("settled = %+v, want every item submitted", settled)
	}

	tasks, err := store.ListByBatch(response.ID)
	if err != nil {
		t.Fatalf("ListByBatch() error = %v", err)
	}
	if len(tasks) != 2 {
		t.Fatalf("tasks = %+v, want two persisted child tasks", tasks)
	}
	sortGenerationTasksByBatchIndex(tasks)
	if tasks[0].BatchItemID != "scene-b" || tasks[1].BatchItemID != "scene-a" {
		t.Fatalf("tasks = %+v, want persisted input order", tasks)
	}
	for index, task := range tasks {
		if task.BatchID != response.ID || task.BatchIndex != index || task.ProjectID != "project-batch" || task.ConversationID != "project-batch-image" {
			t.Fatalf("task[%d] = %+v, want batch metadata", index, task)
		}
	}
	for index, item := range settled.Items {
		if item.TaskID == "" {
			t.Fatalf("item[%d] = %+v, want task id after submission", index, item)
		}
	}
}

func TestCreateGenerationBatchAllowsPartialSuccess(t *testing.T) {
	workflow, _ := newGenerationBatchTestWorkflow(t)

	response, status, err := workflow.CreateGenerationBatch(context.Background(), GenerationBatchRequest{
		Items: []GenerationBatchItemRequest{
			{ID: "valid", Request: generationBatchImageRequest("valid prompt")},
			{ID: "invalid", Request: generationBatchImageRequest("   ")},
		},
	})
	if err != nil || status != http.StatusOK {
		t.Fatalf("CreateGenerationBatch() status = %d error = %v", status, err)
	}
	// 空 prompt 不需要调模型就能判定，因此在受理阶段就落终态。
	if response.Status != generationBatchStatusPartial || response.Accepted != 1 || response.Failed != 1 {
		t.Fatalf("response = %+v, want partial acceptance", response)
	}
	if response.Items[0].Status != generationBatchItemQueued ||
		response.Items[1].Status != generationBatchItemFailed ||
		!strings.Contains(response.Items[1].Error, "prompt") {
		t.Fatalf("items = %+v, want one queued and one prompt error", response.Items)
	}

	settled := waitForGenerationBatchSettled(t, workflow, response.ID)
	if settled.Items[0].TaskID == "" {
		t.Fatalf("settled = %+v, want the valid item submitted", settled)
	}
	if settled.Items[1].Status != generationBatchItemFailed || settled.Items[1].TaskID != "" {
		t.Fatalf("settled = %+v, want the empty-prompt item to stay failed", settled)
	}
}

func TestCreateGenerationBatchReportsTrustedPreflightFailurePerItem(t *testing.T) {
	workflow, store := newGenerationBatchTestWorkflow(t)

	response, status, err := workflow.CreateGenerationBatch(context.Background(), GenerationBatchRequest{
		Items: []GenerationBatchItemRequest{
			{ID: "valid", Request: generationBatchImageRequest("valid prompt")},
			{
				ID:             "unconfirmed",
				Request:        generationBatchImageRequest("must not submit"),
				PreflightError: "generation confirmation is missing",
			},
		},
	})
	if err != nil || status != http.StatusOK {
		t.Fatalf("CreateGenerationBatch() status = %d error = %v", status, err)
	}
	if response.Status != generationBatchStatusPartial || response.Accepted != 1 || response.Failed != 1 {
		t.Fatalf("response = %+v, want one accepted item and one preflight failure", response)
	}
	if !strings.Contains(response.Items[1].Error, "confirmation is missing") {
		t.Fatalf("items = %+v, want a non-submitted preflight failure", response.Items)
	}

	waitForGenerationBatchSettled(t, workflow, response.ID)
	tasks, err := store.ListByBatch(response.ID)
	if err != nil {
		t.Fatalf("ListByBatch() error = %v", err)
	}
	if len(tasks) != 1 || tasks[0].BatchItemID != "valid" {
		t.Fatalf("tasks = %+v, want only the authorized item submitted", tasks)
	}
}

func TestCreateGenerationBatchValidatesStructureBeforeSubmission(t *testing.T) {
	workflow, store := newGenerationBatchTestWorkflow(t)

	tests := []struct {
		name    string
		request GenerationBatchRequest
	}{
		{name: "empty"},
		{
			name: "duplicate item ids",
			request: GenerationBatchRequest{Items: []GenerationBatchItemRequest{
				{ID: "same", Request: generationBatchImageRequest("one")},
				{ID: "same", Request: generationBatchImageRequest("two")},
			}},
		},
		{
			name: "too many items",
			request: GenerationBatchRequest{Items: func() []GenerationBatchItemRequest {
				items := make([]GenerationBatchItemRequest, 51)
				for index := range items {
					items[index] = GenerationBatchItemRequest{
						ID:      fmt.Sprintf("item-%d", index),
						Request: generationBatchImageRequest("prompt"),
					}
				}
				return items
			}()},
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			_, status, err := workflow.CreateGenerationBatch(context.Background(), test.request)
			if err == nil || status != http.StatusBadRequest {
				t.Fatalf("CreateGenerationBatch() status = %d error = %v, want bad request", status, err)
			}
		})
	}
	tasks, err := store.List()
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if len(tasks) != 0 {
		t.Fatalf("tasks = %+v, want no submissions after structural errors", tasks)
	}
}

func TestGenerationBatchDegradesToOriginalPromptWhenOptimizationFails(t *testing.T) {
	workflow, _ := newGenerationBatchTestWorkflow(t)

	response, status, err := workflow.CreateGenerationBatch(context.Background(), GenerationBatchRequest{
		Kind:      string(coregeneration.KindImage),
		ProjectID: "project-batch",
		Items:     []GenerationBatchItemRequest{{ID: "scene-a", Request: generationBatchImageRequest("原始提示词")}},
		PromptOptimization: &GenerationPromptOptimizationRequest{
			RouteID: "missing-text-route",
		},
	})
	if err != nil || status != http.StatusOK {
		t.Fatalf("CreateGenerationBatch() status = %d error = %v", status, err)
	}
	settled := waitForGenerationBatchSettled(t, workflow, response.ID)
	/*
	 * 优化是增强不是前置条件：优化失败也必须继续用原始提示词出图，
	 * 同时把失败原因留在批次项上，让用户知道这次「没优化」。
	 */
	item := settled.Items[0]
	if item.TaskID == "" {
		t.Fatalf("item = %+v, want the item to still be submitted", item)
	}
	if item.OptimizationError == "" {
		t.Fatalf("item = %+v, want a recorded optimization failure", item)
	}
	if item.OptimizedPrompt != "" {
		t.Fatalf("item = %+v, want no optimized prompt stored", item)
	}
}

func TestRecoverGenerationBatchesPausesQueuedAndMarksInterruptedUncertain(t *testing.T) {
	workflow, store := newGenerationBatchTestWorkflow(t)

	now := time.Now().UTC()
	expired := now.Add(-time.Hour)
	batch := domain.GenerationBatchModel{
		ID:          "generation-batch-recover",
		ProjectID:   "project-batch",
		Kind:        string(coregeneration.KindImage),
		Status:      generationBatchStatusRunning,
		Total:       2,
		Concurrency: 2,
		RequestedAt: now,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	request, err := encodeGenerationBatchItemRequest(generationBatchImageRequest("resume prompt"))
	if err != nil {
		t.Fatalf("encoding item request: %v", err)
	}
	items := []domain.GenerationBatchItemModel{
		{
			BatchID: batch.ID, ItemID: "resume", BatchIndex: 0,
			Status: generationBatchItemQueued, Prompt: "resume prompt",
			RequestJSON: request, CreatedAt: now, UpdatedAt: now,
		},
		{
			BatchID: batch.ID, ItemID: "interrupted", BatchIndex: 1,
			Status: generationBatchItemSubmitting, Prompt: "interrupted prompt",
			RequestJSON: request, LeaseUntil: &expired, CreatedAt: now, UpdatedAt: now,
		},
	}
	if err := workflow.generationBatches.CreateGenerationBatch(batch, items); err != nil {
		t.Fatalf("CreateGenerationBatch() error = %v", err)
	}

	workflow.RecoverGenerationBatches(now.Add(time.Second))

	settled, found, err := workflow.GetGenerationBatch(batch.ID)
	if err != nil || !found || settled.Status != generationBatchStatusPaused {
		t.Fatalf("recovered batch = %+v, found = %v, error = %v", settled, found, err)
	}
	var resumed *GenerationBatchItemRecord
	var interrupted *GenerationBatchItemRecord
	for index := range settled.Items {
		switch settled.Items[index].ID {
		case "resume":
			resumed = &settled.Items[index]
		case "interrupted":
			interrupted = &settled.Items[index]
		}
	}
	if resumed == nil || interrupted == nil {
		t.Fatalf("items = %+v, want both recovered slots", settled.Items)
	}
	if resumed.TaskID != "" || resumed.Status != generationBatchItemQueued {
		t.Fatalf("resumed item = %+v, want queued without submission", resumed)
	}
	// S1：中断项可能已在供应商侧生效，只能标记为结果未知，绝不自动重提。
	if interrupted.Status != generationBatchItemUncertain {
		t.Fatalf("interrupted item = %+v, want uncertain", interrupted)
	}
	if interrupted.Retryable {
		t.Fatalf("interrupted item = %+v, must not offer an automatic retry", interrupted)
	}
	tasks, err := store.ListByBatch(batch.ID)
	if err != nil {
		t.Fatalf("ListByBatch() error = %v", err)
	}
	if len(tasks) != 0 {
		t.Fatalf("tasks = %+v, want no automatic submission", tasks)
	}
	if _, found, err := workflow.ResumeGenerationBatch(batch.ID); err != nil || !found {
		t.Fatalf("ResumeGenerationBatch() found = %v, error = %v", found, err)
	}
	settled = waitForGenerationBatchSettled(t, workflow, batch.ID)
	if settled.Items[0].TaskID == "" || settled.Items[1].Status != generationBatchItemUncertain {
		t.Fatalf("resumed items = %+v", settled.Items)
	}
}

func TestRecoverGenerationBatchBindsExistingTask(t *testing.T) {
	workflow, store := newGenerationBatchTestWorkflow(t)
	now := time.Now().UTC()
	batch := domain.GenerationBatchModel{ID: "recover-binding", Status: generationBatchStatusRunning, Total: 1, CreatedAt: now, UpdatedAt: now}
	item := domain.GenerationBatchItemModel{BatchID: batch.ID, ItemID: "item", Status: generationBatchItemSubmitting, CreatedAt: now, UpdatedAt: now}
	if err := workflow.generationBatches.CreateGenerationBatch(batch, []domain.GenerationBatchItemModel{item}); err != nil {
		t.Fatal(err)
	}
	if err := store.Upsert(GenerationTaskRecord{ID: "existing-task", BatchID: batch.ID, BatchItemID: item.ItemID, Kind: "image", Status: "submitted"}); err != nil {
		t.Fatal(err)
	}
	workflow.RecoverGenerationBatches(now.Add(time.Second))
	items, err := workflow.generationBatches.ListGenerationBatchItems(batch.ID)
	if err != nil || len(items) != 1 || items[0].GenerationTaskID != "existing-task" || items[0].Status != generationBatchItemSubmitted {
		t.Fatalf("recovered items = %+v, error = %v", items, err)
	}
}

func TestBatchSlotWaitsUntilTaskFinishes(t *testing.T) {
	workflow, store := newGenerationBatchTestWorkflow(t)
	task := GenerationTaskRecord{ID: "slot-task", Kind: "image", Status: "submitted"}
	if err := store.Upsert(task); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan struct{})
	go func() { workflow.waitForGenerationBatchTask(ctx, task.ID); close(done) }()
	select {
	case <-done:
		t.Fatal("slot released before completion")
	case <-time.After(100 * time.Millisecond):
	}
	task.Status = "completed"
	if err := store.Upsert(task); err != nil {
		t.Fatal(err)
	}
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("slot was not released after completion")
	}
}

func TestBatchCancellationAndSubmissionClaimsAreExclusive(t *testing.T) {
	workflow, _ := newGenerationBatchTestWorkflow(t)
	batch := domain.GenerationBatchModel{ID: "claim-race", Status: generationBatchStatusRunning}
	items := []domain.GenerationBatchItemModel{
		{ItemID: "cancel-first", Status: generationBatchItemOptimizing},
		{ItemID: "submit-first", Status: generationBatchItemOptimizing},
	}
	if err := workflow.generationBatches.CreateGenerationBatch(batch, items); err != nil {
		t.Fatal(err)
	}
	if err := workflow.generationBatches.UpdateGenerationBatchItemsStatus(batch.ID, []string{"cancel-first"}, generationBatchItemCanceled, "取消"); err != nil {
		t.Fatal(err)
	}
	claimed, err := workflow.generationBatches.TransitionGenerationBatchItem(batch.ID, "cancel-first", generationBatchItemOptimizing, generationBatchItemSubmitting, "提交", nil)
	if err != nil || claimed {
		t.Fatalf("canceled item claim = %v, error = %v", claimed, err)
	}
	claimed, err = workflow.generationBatches.TransitionGenerationBatchItem(batch.ID, "submit-first", generationBatchItemOptimizing, generationBatchItemSubmitting, "提交", nil)
	if err != nil || !claimed {
		t.Fatalf("submission claim = %v, error = %v", claimed, err)
	}
	if err := workflow.generationBatches.UpdateGenerationBatchItemsStatus(batch.ID, []string{"submit-first"}, generationBatchItemCanceled, "取消"); err != nil {
		t.Fatal(err)
	}
	item, err := workflow.getGenerationBatchItem(batch.ID, "submit-first")
	if err != nil || item.Status != generationBatchItemSubmitting {
		t.Fatalf("submitted item = %+v, error = %v", item, err)
	}
}

func TestCancelGenerationBatchStopsQueuedItems(t *testing.T) {
	workflow, store := newGenerationBatchTestWorkflow(t)

	now := time.Now().UTC()
	batch := domain.GenerationBatchModel{
		ID:          "generation-batch-cancel",
		ProjectID:   "project-batch",
		Kind:        string(coregeneration.KindImage),
		Status:      generationBatchStatusQueued,
		Total:       1,
		Concurrency: 1,
		RequestedAt: now,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	request, err := encodeGenerationBatchItemRequest(generationBatchImageRequest("cancel me"))
	if err != nil {
		t.Fatalf("encoding item request: %v", err)
	}
	items := []domain.GenerationBatchItemModel{{
		BatchID: batch.ID, ItemID: "queued", BatchIndex: 0,
		Status: generationBatchItemQueued, Prompt: "cancel me",
		RequestJSON: request, CreatedAt: now, UpdatedAt: now,
	}}
	if err := workflow.generationBatches.CreateGenerationBatch(batch, items); err != nil {
		t.Fatalf("CreateGenerationBatch() error = %v", err)
	}

	response, ok, err := workflow.CancelGenerationBatch(batch.ID)
	if err != nil || !ok {
		t.Fatalf("CancelGenerationBatch() ok = %v error = %v", ok, err)
	}
	if response.Items[0].Status != generationBatchItemCanceled {
		t.Fatalf("items = %+v, want the queued item canceled", response.Items)
	}
	tasks, err := store.ListByBatch(batch.ID)
	if err != nil {
		t.Fatalf("ListByBatch() error = %v", err)
	}
	if len(tasks) != 0 {
		t.Fatalf("tasks = %+v, want nothing submitted after cancel", tasks)
	}
}

// waitForGenerationBatchSettled blocks until the background runner settles the
// batch, so runner assertions stay deterministic without sleeping blindly.
func waitForGenerationBatchSettled(t *testing.T, workflow *GenerationService, batchID string) GenerationBatchTasksResponse {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	var last GenerationBatchTasksResponse
	for time.Now().Before(deadline) {
		response, ok, err := workflow.GetGenerationBatch(batchID)
		if err != nil {
			t.Fatalf("GetGenerationBatch() error = %v", err)
		}
		if !ok {
			t.Fatalf("GetGenerationBatch() found = false for %q", batchID)
		}
		last = response
		if response.Queued == 0 && response.Optimizing == 0 && response.Active == 0 {
			return response
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("generation batch %q did not settle: %+v", batchID, last)
	return last
}

func sortGenerationTasksByBatchIndex(tasks []GenerationTaskRecord) {
	for outer := 1; outer < len(tasks); outer++ {
		for inner := outer; inner > 0 && tasks[inner-1].BatchIndex > tasks[inner].BatchIndex; inner-- {
			tasks[inner-1], tasks[inner] = tasks[inner], tasks[inner-1]
		}
	}
}

func newGenerationBatchTestWorkflow(t *testing.T) (*GenerationService, *GenerationTaskService) {
	t.Helper()
	db, err := repository.OpenWorkspaceDB(filepath.Join(t.TempDir(), "workspace.db"))
	testutil.CloseDB(t, db)
	if err != nil {
		t.Fatalf("OpenWorkspaceDB() error = %v", err)
	}
	now := domain.TimeFromString("2026-07-11T00:00:00Z")
	if err := db.Create(&domain.WorkspaceProjectModel{
		ID:          "project-batch",
		Name:        "Batch project",
		Category:    "drama",
		Status:      "active",
		RelativeDir: "project-batch",
		CreatedAt:   now,
		UpdatedAt:   now,
	}).Error; err != nil {
		t.Fatalf("creating project fixture: %v", err)
	}
	repo := repository.NewGenerationTaskRepositoryFromDB(db)
	var idCounter atomic.Int64
	store := NewGenerationTaskServiceFromRepository(repo, nil, func(prefix string) (string, error) {
		return fmt.Sprintf("%s-%d", prefix, idCounter.Add(1)), nil
	})
	settingsSvc := settings.NewSettings(&generationTestAPIKeyStore{
		values: map[string]string{coregeneration.ProviderDMX: "sk-image"},
	})
	workflow := NewGenerationService(settingsSvc, store, nil)
	workflow.SetGenerationBatches(repository.NewGenerationBatchRepositoryFromDB(db))
	workflow.generationProviderFactory = func(coregeneration.ModelRoute) (coregeneration.Provider, error) {
		return &stubImageProvider{generateResponse: coregeneration.Response{Status: "completed"}}, nil
	}
	return workflow, store
}

func encodeGenerationBatchItemRequest(request GenerationMessageRequest) (string, error) {
	encoded, err := json.Marshal(request)
	if err != nil {
		return "", err
	}
	return string(encoded), nil
}

func generationBatchImageRequest(prompt string) GenerationMessageRequest {
	return GenerationMessageRequest{
		Kind:    string(coregeneration.KindImage),
		RouteID: coregeneration.RouteDMXGPTImage2,
		ModelID: coregeneration.ModelGPTImage2,
		Model:   "gpt-image-2-ssvip",
		Prompt:  prompt,
		Params: map[string]any{
			"aspectRatio": "1:1",
			"resolution":  "1K",
		},
	}
}
