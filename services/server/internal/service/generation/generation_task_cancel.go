package generation

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"
)

// 单条任务的取消语义：只由用户显式点击「取消生成」触发。
//
// 这里刻意不做任何「顺手取消」：切角色、关弹窗、换页面都不调这个接口，
// 正在跑的任务照跑，结果照收。取消是用户的决定，不是界面的副作用。

// generationTaskCanceledStatus 是用户主动停掉的任务终态。写库时用小写，
// 与其余状态保持一致；isCanceledGenerationTaskStatus 兼容 canceled/cancelled。
const generationTaskCanceledStatus = "canceled"

// generationTaskCanceledMessage 是取消后显示在卡片上的说明。
// 后半句很重要：取消只停本地等待，供应商侧可能已经受理并计费。
const generationTaskCanceledMessage = "已取消，不再等待这次生成的结果。上游可能仍在出图，可稍后重试。"

// generationTaskCanceledError 是取消任务写入 Error 字段的值。
// 它与 status 一起表达「不是失败，是用户叫停」，前端据此不显示成红色失败。
const generationTaskCanceledError = "已由用户取消"

// ErrGenerationTaskNotCancelable 表示这条任务已经结束，取消没有意义。
// handler 据此返回 409 并给出中文说明，而不是假装取消成功。
var ErrGenerationTaskNotCancelable = errors.New("generation task already settled")

// generationTaskRun 是一条正在执行的生成协程的取消句柄。
// 指针作为身份标识：旧协程退出时只注销自己，不会误删重试后新注册的句柄。
type generationTaskRun struct {
	cancel context.CancelFunc
}

// beginGenerationTaskRun 给一条任务的执行协程装上可取消的 ctx，并登记到运行表。
// 返回的 release 必须在协程退出时调用（defer），否则取消表会残留失效句柄。
func (workflow *GenerationService) beginGenerationTaskRun(
	ctx context.Context,
	taskID string,
) (context.Context, func()) {
	taskID = strings.TrimSpace(taskID)
	if workflow == nil || taskID == "" {
		return ctx, func() {}
	}
	runCtx, cancel := context.WithCancel(ctx)
	run := &generationTaskRun{cancel: cancel}

	workflow.generationTaskRunsMu.Lock()
	if workflow.generationTaskRuns == nil {
		workflow.generationTaskRuns = map[string]*generationTaskRun{}
	}
	// 同一任务可能被重试过而旧协程还没退干净：先掐掉旧的，只保留最新一次。
	if previous, ok := workflow.generationTaskRuns[taskID]; ok {
		previous.cancel()
	}
	workflow.generationTaskRuns[taskID] = run
	workflow.generationTaskRunsMu.Unlock()

	return runCtx, func() {
		workflow.generationTaskRunsMu.Lock()
		if current, ok := workflow.generationTaskRuns[taskID]; ok && current == run {
			delete(workflow.generationTaskRuns, taskID)
		}
		workflow.generationTaskRunsMu.Unlock()
		cancel()
	}
}

// abortGenerationTaskRun 取消一条任务正在执行的协程，报告是否确有协程在跑。
// 没有在跑的协程不算失败：任务可能停在轮询阶段，状态照样能落 canceled。
func (workflow *GenerationService) abortGenerationTaskRun(taskID string) bool {
	taskID = strings.TrimSpace(taskID)
	if workflow == nil || taskID == "" {
		return false
	}
	workflow.generationTaskRunsMu.Lock()
	run, ok := workflow.generationTaskRuns[taskID]
	if ok {
		delete(workflow.generationTaskRuns, taskID)
	}
	workflow.generationTaskRunsMu.Unlock()
	if ok && run != nil {
		run.cancel()
	}
	return ok
}

// CancelGenerationTask 停掉一条生成任务。
//
// 三件事，缺一不可：
//  1. 掐断还在跑的执行协程（提交/生成），否则它会继续等上游，并且把结果写回来；
//  2. 把任务状态落成 canceled——这是界面停止转圈的唯一依据；
//  3. 如果它属于某个批次，把批次项同步成 canceled，让批次进度立刻反映出来。
//
// 已经结束（完成/失败）的任务返回 ErrGenerationTaskNotCancelable，不伪造成功；
// 已经取消过的任务直接返回当前记录，重复点击不报错。
func (workflow *GenerationService) CancelGenerationTask(id string) (GenerationTaskRecord, bool, error) {
	if workflow == nil || workflow.generationTasks == nil {
		return GenerationTaskRecord{}, false, fmt.Errorf("generation task service is unavailable")
	}
	id = strings.TrimSpace(id)
	if id == "" {
		return GenerationTaskRecord{}, false, nil
	}

	task, found, err := workflow.generationTasks.Get(id)
	if err != nil {
		return GenerationTaskRecord{}, false, err
	}
	if !found {
		return GenerationTaskRecord{}, false, nil
	}
	if isCanceledGenerationTaskStatus(task.Status) {
		return GenerationTaskForClient(task), true, nil
	}
	// timeout 是视频软超时：界面已经停了转圈，但任务还在后台查，用户可以叫停。
	if !IsActiveGenerationStatus(task.Status) && !strings.EqualFold(strings.TrimSpace(task.Status), "timeout") {
		return GenerationTaskForClient(task), true, ErrGenerationTaskNotCancelable
	}

	workflow.abortGenerationTaskRun(task.ID)

	// 保留已有素材：取消只是停止等待，已经拿到的结果仍然是用户的。
	nextTask := task
	nextTask.Status = generationTaskCanceledStatus
	nextTask.Message = generationTaskCanceledMessage
	nextTask.Error = generationTaskCanceledError
	nextTask.ErrorCode = generationTaskCanceledStatus
	nextTask.ErrorType = ""
	// 允许重试：取消往往是因为等太久，用户十有八九想再跑一次。
	nextTask.Retryable = true
	nextTask.UpdatedAt = time.Now().UTC().Format(time.RFC3339Nano)
	if err := workflow.generationTasks.Upsert(nextTask); err != nil {
		return GenerationTaskForClient(task), true, err
	}
	workflow.syncGenerationNotificationTask(nextTask)
	_ = workflow.generationTasks.RecordAttempt(nextTask.ID, "cancel", nextTask.Status, nextTask.Message, nil)
	workflow.cancelGenerationBatchItemForTask(nextTask)

	stored, stillFound, getErr := workflow.generationTasks.Get(nextTask.ID)
	if getErr != nil || !stillFound {
		return GenerationTaskForClient(nextTask), true, getErr
	}
	return GenerationTaskForClient(stored), true, nil
}

// cancelGenerationBatchItemForTask 把批量子项同步成 canceled 并重算批次头。
// 单项取消之后批次进度必须跟着动，否则面板上还在显示「生成中」。
func (workflow *GenerationService) cancelGenerationBatchItemForTask(task GenerationTaskRecord) {
	if workflow == nil || workflow.generationBatches == nil {
		return
	}
	batchID := strings.TrimSpace(task.BatchID)
	itemID := strings.TrimSpace(task.BatchItemID)
	if batchID == "" || itemID == "" {
		return
	}
	item, err := workflow.getGenerationBatchItem(batchID, itemID)
	if err != nil {
		slog.Warn(
			"generation batch item cancel skipped",
			"batch_id", batchID,
			"item_id", itemID,
			"error", err,
		)
		return
	}
	if isTerminalGenerationBatchItemStatus(item.Status) {
		return
	}
	workflow.finishGenerationBatchItem(item, generationBatchItemCanceled, "", "已取消这次生成。", "", false)
	workflow.settleGenerationBatch(batchID)
}

// isCanceledGenerationTaskStatus 判断任务是否已被用户取消。
func isCanceledGenerationTaskStatus(status string) bool {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "canceled", "cancelled":
		return true
	default:
		return false
	}
}

// generationRunCanceled 报告这次执行是不是被用户取消掐断的。
//
// 只看 ctx 而不看 err：供应商可能把 context.Canceled 包成自己的错误类型，
// 而 ctx.Err() 是我们自己写下的唯一事实。
func generationRunCanceled(ctx context.Context) bool {
	return ctx != nil && ctx.Err() == context.Canceled
}
