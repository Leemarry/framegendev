package generation

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
)

// generationBatchRunner drives one batch from queued to settled.
//
// 执行器只做三件事：取一个待执行项、按「优化→提交」推进它、把结果写回批次项。
// 它不定义任何新的生成逻辑——优化复用 createPromptOptimizationHistoryTask，
// 提交复用 CreateGenerationMessage，所以单项入口与批量入口不会漂移。
func (workflow *GenerationService) startGenerationBatchRunner(batchID string) {
	if workflow == nil || workflow.generationBatches == nil {
		return
	}
	batchID = strings.TrimSpace(batchID)
	if batchID == "" {
		return
	}
	workflow.generationBatchRunnersMu.Lock()
	defer workflow.generationBatchRunnersMu.Unlock()
	if workflow.generationBatchRunners == nil {
		workflow.generationBatchRunners = map[string]struct{}{}
	}
	if _, running := workflow.generationBatchRunners[batchID]; running {
		return
	}
	workflow.generationBatchRunners[batchID] = struct{}{}
	go func() {
		defer func() {
			workflow.generationBatchRunnersMu.Lock()
			delete(workflow.generationBatchRunners, batchID)
			workflow.generationBatchRunnersMu.Unlock()
		}()
		workflow.runGenerationBatch(context.Background(), batchID)
	}()
}

// runGenerationBatch processes every queued item of a batch in concurrency waves.
func (workflow *GenerationService) runGenerationBatch(ctx context.Context, batchID string) {
	batch, err := workflow.generationBatches.GetGenerationBatch(batchID)
	if err != nil {
		if !repository.IsRecordNotFound(err) {
			slog.Warn("generation batch runner could not load batch", "batch_id", batchID, "error", err)
		}
		return
	}
	if isSettledGenerationBatchStatus(batch.Status) {
		return
	}
	now := time.Now().UTC()
	batch.Status = generationBatchStatusRunning
	if batch.StartedAt == nil {
		batch.StartedAt = &now
	}
	batch.UpdatedAt = now
	if err := workflow.generationBatches.UpdateGenerationBatch(batch); err != nil {
		slog.Warn("generation batch runner could not mark batch running", "batch_id", batchID, "error", err)
	}
	workflow.publishGenerationBatchProgress(batch)

	items, err := workflow.generationBatches.ListGenerationBatchItems(batchID)
	if err != nil {
		slog.Warn("generation batch runner could not list items", "batch_id", batchID, "error", err)
		return
	}
	optimization := decodeGenerationBatchPromptOptimization(batch.PromptOptimizationJSON)

	concurrency := batch.Concurrency
	if concurrency <= 0 {
		concurrency = min(generationBatchConcurrency, len(items))
	}
	if concurrency <= 0 {
		concurrency = 1
	}
	semaphore := make(chan struct{}, concurrency)
	var waitGroup sync.WaitGroup
	for index := range items {
		item := items[index]
		if strings.TrimSpace(item.Status) != generationBatchItemQueued {
			continue
		}
		if ctx.Err() != nil {
			break
		}
		waitGroup.Add(1)
		semaphore <- struct{}{}
		go func() {
			defer waitGroup.Done()
			defer func() { <-semaphore }()
			workflow.runGenerationBatchItem(ctx, batch, item, optimization)
		}()
	}
	waitGroup.Wait()
	workflow.settleGenerationBatch(batchID)
}

// runGenerationBatchItem advances one item: optimize, then submit.
func (workflow *GenerationService) runGenerationBatchItem(
	ctx context.Context,
	batch domain.GenerationBatchModel,
	item domain.GenerationBatchItemModel,
	optimization *GenerationPromptOptimizationRequest,
) {
	request, err := decodeGenerationBatchItemRequest(item.RequestJSON)
	if err != nil {
		workflow.finishGenerationBatchItem(item, generationBatchItemFailed, "", "提交失败", err.Error(), false)
		return
	}
	/*
	 * batchId/batchItemId/batchIndex 是服务端内部字段（json:"-"），不会随
	 * request_json 持久化，必须在这里从批次项行恢复，否则子任务会丢掉
	 * 批次归属，进度也就无法按批次聚合。
	 */
	request.BatchID = batch.ID
	request.BatchItemID = item.ItemID
	request.BatchIndex = item.BatchIndex

	// 取消发生在取项与执行之间：先落一次 optimizing 再复查状态，
	// 避免把已经被取消的项又提交出去。
	if !workflow.claimGenerationBatchItem(item) {
		return
	}

	optimizedPrompt, optimizationTaskID, optimizationErr := workflow.optimizeGenerationBatchItemPrompt(
		ctx, batch, request, optimization,
	)
	// 分镜视频的优化失败必须停止；其他素材保留原有的未优化降级行为。
	if optimizationErr != nil {
		optimizationErrText := optimizationErr.Error()
		workflow.patchGenerationBatchItem(item, func(model *domain.GenerationBatchItemModel) {
			model.OptimizationError = optimizationErrText
			model.OptimizationTaskID = optimizationTaskID
		})
		if isVideoGenerationRequest(request) && isStoryboardGenerationRequest(request) {
			workflow.finishGenerationBatchItem(item, generationBatchItemFailed, "", "提示词优化失败", optimizationErrText, false)
			return
		}
		optimizedPrompt = ""
	}

	submitRequest := request
	if strings.TrimSpace(optimizedPrompt) != "" {
		submitRequest.Prompt = optimizedPrompt
	}
	submitRequest.PromptOptimization = nil

	generationResponse, status, err := workflow.CreateGenerationMessage(ctx, submitRequest)
	if err != nil {
		message := strings.TrimSpace(err.Error())
		if message == "" {
			message = "生成提交失败"
		}
		workflow.finishGenerationBatchItem(item, generationBatchItemFailed, "", "提交失败", message, status >= http.StatusInternalServerError)
		return
	}

	// 子任务 id 直接取自提交回执：重新按 batchId 扫任务表既慢又可能读到
	// 别的一次尝试，回执才是这次提交的唯一事实。
	taskID := strings.TrimSpace(generationResponse.ID)
	workflow.finishGenerationBatchItem(
		item,
		generationBatchItemSubmitted,
		optimizedPrompt,
		firstNonEmpty(strings.TrimSpace(generationResponse.Message), "已接单，生成中。"),
		"",
		false,
	)
	if taskID != "" {
		// 绑定子任务 id 是记账；状态不能顺手改成 submitted——用户可能刚刚取消过。
		bindStatus := generationBatchItemSubmitted
		if current, getErr := workflow.getGenerationBatchItem(batch.ID, item.ItemID); getErr == nil &&
			strings.TrimSpace(current.Status) == generationBatchItemCanceled {
			bindStatus = generationBatchItemCanceled
		}
		if err := workflow.generationBatches.SetGenerationBatchItemGenerationTask(
			batch.ID, item.ItemID, taskID, bindStatus,
		); err != nil {
			slog.Warn("generation batch item task binding failed", "batch_id", batch.ID, "item_id", item.ItemID, "error", err)
		}
	}
}

// optimizeGenerationBatchItemPrompt runs the shared prompt optimization path.
//
// 只有显式开启了提示词优化才调用模型；未开启时返回空串，调用方保持原提示词。
func (workflow *GenerationService) optimizeGenerationBatchItemPrompt(
	ctx context.Context,
	batch domain.GenerationBatchModel,
	request GenerationMessageRequest,
	optimization *GenerationPromptOptimizationRequest,
) (string, string, error) {
	if optimization == nil {
		return "", "", nil
	}
	optimizationPayload := *optimization
	if strings.TrimSpace(optimizationPayload.ProjectID) == "" {
		optimizationPayload.ProjectID = batch.ProjectID
	}
	// 刻意不填 ConversationID：交给 createPromptOptimizationHistoryTask 按
	// projectId 派生优化会话，保证整批优化历史落在同一个会话里。
	optimizedRequest := request
	optimizedRequest.BatchID = batch.ID
	optimizedRequest.PromptOptimization = &optimizationPayload

	conversation := GenerationConversationRecord{
		ID:      batch.ConversationID,
		ScopeID: batch.ScopeID,
		Kind:    batch.Kind,
	}
	optimizationMessage, optimizedPrompt, status, err := workflow.createPromptOptimizationHistoryTask(
		ctx, optimizedRequest, conversation,
	)
	if err != nil {
		if status <= 0 {
			status = 0
		}
		return "", strings.TrimSpace(optimizationMessage.ID), err
	}
	return strings.TrimSpace(optimizedPrompt), strings.TrimSpace(optimizationMessage.ID), nil
}

// claimGenerationBatchItem moves a queued item to optimizing and reports whether
// it is still ours to run. A canceled item stays canceled.
func (workflow *GenerationService) claimGenerationBatchItem(item domain.GenerationBatchItemModel) bool {
	lease := time.Now().UTC().Add(generationBatchItemLease)
	claimed := false
	workflow.patchGenerationBatchItem(item, func(model *domain.GenerationBatchItemModel) {
		if strings.TrimSpace(model.Status) != generationBatchItemQueued {
			return
		}
		model.Status = generationBatchItemOptimizing
		model.Message = "正在优化提示词并提交生成。"
		model.Attempts = model.Attempts + 1
		model.LeaseUntil = &lease
		claimed = true
	})
	return claimed
}

// patchGenerationBatchItem reads the current row, applies the mutation and writes
// it back, so concurrent phase changes never clobber each other's columns.
func (workflow *GenerationService) patchGenerationBatchItem(
	item domain.GenerationBatchItemModel,
	mutate func(*domain.GenerationBatchItemModel),
) {
	current := item
	if stored, err := workflow.getGenerationBatchItem(item.BatchID, item.ItemID); err == nil {
		current = stored
	}
	mutate(&current)
	current.UpdatedAt = time.Now().UTC()
	if err := workflow.generationBatches.UpdateGenerationBatchItem(current); err != nil {
		slog.Warn(
			"generation batch item update failed",
			"batch_id", item.BatchID,
			"item_id", item.ItemID,
			"error", err,
		)
	}
}

func (workflow *GenerationService) finishGenerationBatchItem(
	item domain.GenerationBatchItemModel,
	status string,
	optimizedPrompt string,
	message string,
	errMessage string,
	retryable bool,
) {
	workflow.patchGenerationBatchItem(item, func(model *domain.GenerationBatchItemModel) {
		// 用户已经取消的这一项，任何阶段推进都不许把它写回来。
		if strings.TrimSpace(model.Status) == generationBatchItemCanceled {
			return
		}
		// 取消或已终态的项不被后来的写入覆盖。
		if isTerminalGenerationBatchItemStatus(model.Status) && isTerminalGenerationBatchItemStatus(status) {
			return
		}
		model.Status = status
		if strings.TrimSpace(optimizedPrompt) != "" {
			model.OptimizedPrompt = optimizedPrompt
		}
		model.Message = message
		model.Error = errMessage
		model.Retryable = retryable
		model.LeaseUntil = nil
	})
}

func (workflow *GenerationService) getGenerationBatchItem(batchID string, itemID string) (domain.GenerationBatchItemModel, error) {
	items, err := workflow.generationBatches.ListGenerationBatchItems(batchID)
	if err != nil {
		return domain.GenerationBatchItemModel{}, err
	}
	for _, item := range items {
		if strings.TrimSpace(item.ItemID) == strings.TrimSpace(itemID) {
			return item, nil
		}
	}
	return domain.GenerationBatchItemModel{}, repository.ErrRecordNotFound
}

// settleGenerationBatch computes the terminal header status from its items.
func (workflow *GenerationService) settleGenerationBatch(batchID string) {
	response, ok, err := workflow.GetGenerationBatch(batchID)
	if err != nil || !ok {
		return
	}
	if response.Queued > 0 || response.Optimizing > 0 || response.Active > 0 {
		workflow.publishGenerationBatchProgress(workflow.mustGetGenerationBatch(batchID))
		return
	}
	batch, err := workflow.generationBatches.GetGenerationBatch(batchID)
	if err != nil {
		return
	}
	if isSettledGenerationBatchStatus(batch.Status) {
		workflow.publishGenerationBatchProgress(batch)
		return
	}
	now := time.Now().UTC()
	batch.Status = response.Status
	batch.SettledAt = &now
	batch.UpdatedAt = now
	if err := workflow.generationBatches.UpdateGenerationBatch(batch); err != nil {
		slog.Warn("generation batch settle failed", "batch_id", batchID, "error", err)
		return
	}
	workflow.publishGenerationBatchProgress(batch)
}

func (workflow *GenerationService) mustGetGenerationBatch(batchID string) domain.GenerationBatchModel {
	batch, err := workflow.generationBatches.GetGenerationBatch(batchID)
	if err != nil {
		return domain.GenerationBatchModel{ID: batchID}
	}
	return batch
}

// RecoverGenerationBatches re-queues batches interrupted by a restart.
//
// S1 策略：queued 项重新入队；optimizing / submitting 项可能已经在供应商侧
// 生效，一律标记 uncertain 等待用户核对，绝不自动重提（避免重复扣费）。
func (workflow *GenerationService) RecoverGenerationBatches(ctx context.Context) {
	if workflow == nil || workflow.generationBatches == nil {
		return
	}
	batches, err := workflow.generationBatches.ListUnsettledGenerationBatches(0)
	if err != nil {
		slog.Warn("generation batch recovery could not list batches", "error", err)
		return
	}
	now := time.Now().UTC()
	for _, batch := range batches {
		items, listErr := workflow.generationBatches.ListGenerationBatchItems(batch.ID)
		if listErr != nil {
			slog.Warn("generation batch recovery could not list items", "batch_id", batch.ID, "error", listErr)
			continue
		}
		resumable := false
		for _, item := range items {
			switch strings.TrimSpace(item.Status) {
			case generationBatchItemQueued:
				resumable = true
			case generationBatchItemOptimizing, generationBatchItemSubmitting:
				if item.LeaseUntil != nil && item.LeaseUntil.After(now) {
					// 还有租约：可能另一个执行器仍在跑（例如同进程内的重复启动），跳过。
					continue
				}
				workflow.finishGenerationBatchItem(
					item,
					generationBatchItemUncertain,
					"",
					"提交中断，请核对创作台任务后再决定是否重试。",
					"提交中断，结果未知",
					true,
				)
			}
		}
		if resumable && !isSettledGenerationBatchStatus(batch.Status) {
			workflow.startGenerationBatchRunner(batch.ID)
			continue
		}
		workflow.settleGenerationBatch(batch.ID)
	}
}

func decodeGenerationBatchItemRequest(raw string) (GenerationMessageRequest, error) {
	var request GenerationMessageRequest
	if strings.TrimSpace(raw) == "" {
		return request, fmt.Errorf("batch item request is empty")
	}
	if err := json.Unmarshal([]byte(raw), &request); err != nil {
		return request, fmt.Errorf("decoding batch item request: %w", err)
	}
	return request, nil
}

func decodeGenerationBatchPromptOptimization(raw string) *GenerationPromptOptimizationRequest {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	var optimization GenerationPromptOptimizationRequest
	if err := json.Unmarshal([]byte(raw), &optimization); err != nil {
		slog.Warn("generation batch prompt optimization snapshot is invalid", "error", err)
		return nil
	}
	return &optimization
}

func isTerminalGenerationBatchItemStatus(status string) bool {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case generationBatchItemCompleted, generationBatchItemFailed, generationBatchItemCanceled, generationBatchItemUncertain:
		return true
	default:
		return false
	}
}

// 批次执行不需要 goroutine 泄漏保护之外的调度，这里集中定义事件发布入口，
// 具体传输由 GenerationNotificationService 承担。
func (workflow *GenerationService) publishGenerationBatchProgress(batch domain.GenerationBatchModel) {
	if workflow == nil || workflow.generationNotifications == nil {
		return
	}
	workflow.generationNotifications.AnnounceBatchProgress(batch)
}
