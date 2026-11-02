package generation

import (
	"context"
	"errors"
	"testing"
	"time"

	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
)

func TestCancelGenerationTaskStopsAnActiveTask(t *testing.T) {
	workflow, store := newGenerationBatchTestWorkflow(t)
	if err := store.Upsert(GenerationTaskRecord{
		ID:      "task-cancel-me",
		Kind:    string(coregeneration.KindImage),
		RouteID: coregeneration.RouteDMXGPTImage2,
		Prompt:  "slow image",
		Status:  "running",
	}); err != nil {
		t.Fatalf("creating task: %v", err)
	}

	// 模拟一个还在跑的执行协程：取消必须把它一起掐掉，否则它会把结果写回来。
	runCtx, release := workflow.beginGenerationTaskRun(context.Background(), "task-cancel-me")
	defer release()

	task, found, err := workflow.CancelGenerationTask("task-cancel-me")
	if err != nil || !found {
		t.Fatalf("CancelGenerationTask() found=%v error=%v", found, err)
	}
	if task.Status != generationTaskCanceledStatus {
		t.Fatalf("task.Status = %q, want %q", task.Status, generationTaskCanceledStatus)
	}
	if !task.Retryable {
		t.Fatalf("task.Retryable = false, want true so the user can run it again")
	}
	select {
	case <-runCtx.Done():
	case <-time.After(time.Second):
		t.Fatal("in-flight run context was not canceled")
	}
}

func TestCancelGenerationTaskIsIdempotent(t *testing.T) {
	workflow, store := newGenerationBatchTestWorkflow(t)
	if err := store.Upsert(GenerationTaskRecord{
		ID:      "task-cancel-twice",
		Kind:    string(coregeneration.KindImage),
		RouteID: coregeneration.RouteDMXGPTImage2,
		Prompt:  "slow image",
		Status:  "submitted",
	}); err != nil {
		t.Fatalf("creating task: %v", err)
	}
	if _, _, err := workflow.CancelGenerationTask("task-cancel-twice"); err != nil {
		t.Fatalf("first CancelGenerationTask() error = %v", err)
	}
	task, found, err := workflow.CancelGenerationTask("task-cancel-twice")
	if err != nil || !found {
		t.Fatalf("second CancelGenerationTask() found=%v error=%v, want a silent no-op", found, err)
	}
	if task.Status != generationTaskCanceledStatus {
		t.Fatalf("task.Status = %q, want canceled", task.Status)
	}
}

func TestCancelGenerationTaskRejectsSettledTask(t *testing.T) {
	workflow, store := newGenerationBatchTestWorkflow(t)
	if err := store.Upsert(GenerationTaskRecord{
		ID:      "task-already-done",
		Kind:    string(coregeneration.KindImage),
		RouteID: coregeneration.RouteDMXGPTImage2,
		Prompt:  "done image",
		Status:  "completed",
	}); err != nil {
		t.Fatalf("creating task: %v", err)
	}

	if _, _, err := workflow.CancelGenerationTask("task-already-done"); !errors.Is(err, ErrGenerationTaskNotCancelable) {
		t.Fatalf("CancelGenerationTask() error = %v, want ErrGenerationTaskNotCancelable", err)
	}
	task, ok, err := store.Get("task-already-done")
	if err != nil || !ok {
		t.Fatalf("Get() ok=%v error=%v", ok, err)
	}
	if task.Status != "completed" {
		t.Fatalf("task.Status = %q, want completed kept", task.Status)
	}
}

// 后台执行体在取消之后才醒过来，是最容易把「已取消」翻回「生成中」的路径。
func TestUpsertExistingDoesNotResurrectCanceledTask(t *testing.T) {
	workflow, store := newGenerationBatchTestWorkflow(t)
	if err := store.Upsert(GenerationTaskRecord{
		ID:      "task-late-write",
		Kind:    string(coregeneration.KindImage),
		RouteID: coregeneration.RouteDMXGPTImage2,
		Prompt:  "slow image",
		Status:  "running",
	}); err != nil {
		t.Fatalf("creating task: %v", err)
	}
	if _, _, err := workflow.CancelGenerationTask("task-late-write"); err != nil {
		t.Fatalf("CancelGenerationTask() error = %v", err)
	}

	existed, err := store.UpsertExisting(GenerationTaskRecord{
		ID:      "task-late-write",
		Kind:    string(coregeneration.KindImage),
		RouteID: coregeneration.RouteDMXGPTImage2,
		Prompt:  "slow image",
		Status:  "completed",
		Assets:  []GenerationAsset{{URL: "https://example.com/late.png", Kind: "image"}},
	})
	if err != nil {
		t.Fatalf("UpsertExisting() error = %v", err)
	}
	if !existed {
		t.Fatal("UpsertExisting() existed = false, want true")
	}
	task, ok, err := store.Get("task-late-write")
	if err != nil || !ok {
		t.Fatalf("Get() ok=%v error=%v", ok, err)
	}
	if task.Status != generationTaskCanceledStatus {
		t.Fatalf("task.Status = %q, want canceled kept against a late write", task.Status)
	}
}

func TestCancelGenerationTaskSyncsBatchItem(t *testing.T) {
	workflow, _ := newGenerationBatchTestWorkflow(t)

	now := time.Now().UTC()
	batch := domain.GenerationBatchModel{
		ID:          "generation-batch-single-cancel",
		ProjectID:   "project-batch",
		Kind:        string(coregeneration.KindImage),
		Status:      generationBatchStatusRunning,
		Total:       1,
		Concurrency: 1,
		RequestedAt: now,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	items := []domain.GenerationBatchItemModel{{
		BatchID: batch.ID, ItemID: "item-1", BatchIndex: 0,
		Status: generationBatchItemSubmitted, Prompt: "cancel this one",
		GenerationTaskID: "task-in-batch",
		CreatedAt:        now, UpdatedAt: now,
	}}
	if err := workflow.generationBatches.CreateGenerationBatch(batch, items); err != nil {
		t.Fatalf("CreateGenerationBatch() error = %v", err)
	}
	if err := workflow.generationTasks.Upsert(GenerationTaskRecord{
		ID:          "task-in-batch",
		BatchID:     batch.ID,
		BatchItemID: "item-1",
		Kind:        string(coregeneration.KindImage),
		RouteID:     coregeneration.RouteDMXGPTImage2,
		Prompt:      "cancel this one",
		Status:      "running",
	}); err != nil {
		t.Fatalf("creating task: %v", err)
	}

	if _, _, err := workflow.CancelGenerationTask("task-in-batch"); err != nil {
		t.Fatalf("CancelGenerationTask() error = %v", err)
	}
	response, ok, err := workflow.GetGenerationBatch(batch.ID)
	if err != nil || !ok {
		t.Fatalf("GetGenerationBatch() ok=%v error=%v", ok, err)
	}
	if response.Items[0].Status != generationBatchItemCanceled {
		t.Fatalf("item = %+v, want canceled", response.Items[0])
	}
	if response.Status != generationBatchStatusCanceled {
		t.Fatalf("batch status = %q, want canceled", response.Status)
	}
	if response.Failed != 1 || response.Active != 0 {
		t.Fatalf("response = %+v, want a settled canceled item and nothing active", response)
	}
}

func TestCancelGenerationTaskMissingTask(t *testing.T) {
	workflow, _ := newGenerationBatchTestWorkflow(t)
	if _, found, err := workflow.CancelGenerationTask("does-not-exist"); err != nil || found {
		t.Fatalf("CancelGenerationTask() found=%v error=%v, want not found", found, err)
	}
}

// 取消接口只服务显式点击，不能因为「同一个任务 ID 被重试」就把旧句柄丢掉。
func TestBeginGenerationTaskRunReplacesPreviousRun(t *testing.T) {
	workflow := &GenerationService{}
	firstCtx, releaseFirst := workflow.beginGenerationTaskRun(context.Background(), "task-retry")
	defer releaseFirst()
	_, releaseSecond := workflow.beginGenerationTaskRun(context.Background(), "task-retry")
	defer releaseSecond()

	select {
	case <-firstCtx.Done():
	case <-time.After(time.Second):
		t.Fatal("previous run context was not canceled when a new run started")
	}
}
