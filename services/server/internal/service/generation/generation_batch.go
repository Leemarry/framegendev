package generation

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/http/dto"
	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/timestamp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
)

const (
	maxGenerationBatchItems = 50
	// generationBatchConcurrency is how many items of one batch may be in the
	// "optimizing → submitting" phase at the same time.
	generationBatchConcurrency = 3
	// generationBatchItemLease bounds how long one item may sit in a non-terminal
	// phase before startup recovery treats it as abandoned.
	generationBatchItemLease = 30 * time.Minute
)

// 批次项阶段。queued → optimizing → submitting → submitted 之后由 generation task
// 接管；completed / failed / canceled / uncertain 是终态。
const (
	generationBatchItemQueued     = "queued"
	generationBatchItemOptimizing = "optimizing"
	generationBatchItemSubmitting = "submitting"
	generationBatchItemSubmitted  = "submitted"
	generationBatchItemCompleted  = "completed"
	generationBatchItemFailed     = "failed"
	generationBatchItemCanceled   = "canceled"
	// generationBatchItemUncertain marks an item that was mid-submission when the
	// process stopped. The provider may already have accepted it, so it is never
	// resubmitted automatically — the user reconciles it (S1 recovery policy).
	generationBatchItemUncertain = "uncertain"
)

// 批次头状态。
const (
	generationBatchStatusQueued    = "queued"
	generationBatchStatusRunning   = "running"
	generationBatchStatusPaused    = "paused"
	generationBatchStatusCompleted = "completed"
	generationBatchStatusPartial   = "partial"
	generationBatchStatusFailed    = "failed"
	generationBatchStatusCanceled  = "canceled"
)

// CreateGenerationBatch accepts a batch, persists it and returns immediately.
//
// 异步受理：这里只做结构校验、建会话和落库，真正的「优化提示词 → 提交出图」
// 由后台执行器按波次推进，因此 HTTP 响应不再等待任何模型调用。
func (workflow *GenerationService) CreateGenerationBatch(
	ctx context.Context,
	payload GenerationBatchRequest,
) (GenerationBatchResponse, int, error) {
	if workflow == nil || workflow.generationTasks == nil {
		return GenerationBatchResponse{}, http.StatusInternalServerError, fmt.Errorf("generation task service is unavailable")
	}
	if workflow.generationBatches == nil {
		return GenerationBatchResponse{}, http.StatusInternalServerError, fmt.Errorf("generation batch repository is unavailable")
	}
	items, err := normalizeGenerationBatchItems(payload.Items)
	if err != nil {
		return GenerationBatchResponse{}, http.StatusBadRequest, err
	}
	if payload.Concurrency < 0 || payload.Concurrency > maxGenerationBatchItems {
		return GenerationBatchResponse{}, http.StatusBadRequest, fmt.Errorf("并发数必须在 1 到 %d 之间", maxGenerationBatchItems)
	}
	concurrency := payload.Concurrency
	if concurrency == 0 {
		concurrency = generationBatchConcurrency
	}
	payload.Kind = strings.TrimSpace(payload.Kind)
	payload.ConversationID = strings.TrimSpace(payload.ConversationID)
	payload.ConversationTitle = strings.TrimSpace(payload.ConversationTitle)
	payload.ScopeID = strings.TrimSpace(payload.ScopeID)
	payload.ProjectID = strings.TrimSpace(payload.ProjectID)
	if payload.ConversationID != "" {
		if payload.Kind == "" {
			return GenerationBatchResponse{}, http.StatusBadRequest, fmt.Errorf("generation batch kind is required with sessionId")
		}
		for _, item := range items {
			itemKind := strings.TrimSpace(item.Request.Kind)
			if itemKind != "" && itemKind != payload.Kind {
				return GenerationBatchResponse{}, http.StatusBadRequest, fmt.Errorf("generation batch item %q kind does not match batch kind", item.ID)
			}
		}
		if payload.ConversationTitle == "" {
			payload.ConversationTitle = "批量生成"
		}
		if _, status, err := workflow.CreateGenerationConversation(CreateGenerationConversationRequest{
			ID:      payload.ConversationID,
			ScopeID: payload.ScopeID,
			Kind:    payload.Kind,
			Title:   payload.ConversationTitle,
		}); err != nil {
			return GenerationBatchResponse{}, status, err
		}
	}
	batchID, err := workflow.generationTasks.idGenerator("generation-batch")
	if err != nil {
		return GenerationBatchResponse{}, http.StatusInternalServerError, fmt.Errorf("creating generation batch id: %w", err)
	}
	batchID = strings.TrimSpace(batchID)
	if batchID == "" {
		return GenerationBatchResponse{}, http.StatusInternalServerError, fmt.Errorf("creating generation batch id: empty id")
	}

	now := time.Now().UTC()
	models := make([]domain.GenerationBatchItemModel, 0, len(items))
	responses := make([]GenerationBatchItemResponse, 0, len(items))
	accepted := 0
	failed := 0
	// Resolve each project/selection once at acceptance, before asynchronous work.
	styleSnapshots := map[string]*dto.GenerationProjectStyleSelection{}
	for index, item := range items {
		request := generationBatchItemRequest(payload, item, batchID, index)
		if request.ProjectStyle != nil && request.ProjectStyle.Mode != "resolved" {
			styleKey := fmt.Sprintf("%s\x00%s\x00%s\x00%t", request.ProjectID, request.ProjectStyle.Mode, request.ProjectStyle.Version, request.ProjectStyle.UseReference)
			if snapshot, ok := styleSnapshots[styleKey]; ok {
				request.ProjectStyle = snapshot
			} else {
				if err := workflow.freezeProjectStyle(&request); err != nil {
					return GenerationBatchResponse{}, http.StatusBadRequest, err
				}
				styleSnapshots[styleKey] = request.ProjectStyle
			}
		}
		model := domain.GenerationBatchItemModel{
			BatchID:    batchID,
			ItemID:     item.ID,
			BatchIndex: index,
			Status:     generationBatchItemQueued,
			Prompt:     strings.TrimSpace(request.Prompt),
			CreatedAt:  now,
			UpdatedAt:  now,
		}
		response := GenerationBatchItemResponse{
			ID:     item.ID,
			Index:  index,
			Status: generationBatchItemQueued,
		}
		/*
		 * 只有「不用调用模型就能判定」的错误在这里立即落终态。其余一律排队，
		 * 由执行器在真正提交时决定成败——这样受理耗时恒定为一次写库。
		 */
		switch {
		case item.PreflightError != "":
			model.Status = generationBatchItemFailed
			model.Error = item.PreflightError
			model.Message = item.PreflightError
			response.Status = generationBatchItemFailed
			response.Error = item.PreflightError
			failed++
		case strings.TrimSpace(request.Prompt) == "":
			model.Status = generationBatchItemFailed
			model.Error = "缺少 prompt"
			model.Message = "缺少 prompt"
			response.Status = generationBatchItemFailed
			response.Error = "缺少 prompt"
			failed++
		default:
			// 优化配置只在批次头存一份，单项请求里不再落第二份副本。
			request.PromptOptimization = nil
			requestJSON, marshalErr := json.Marshal(request)
			if marshalErr != nil {
				return GenerationBatchResponse{}, http.StatusInternalServerError, fmt.Errorf("encoding generation batch item %q: %w", item.ID, marshalErr)
			}
			model.RequestJSON = string(requestJSON)
			accepted++
		}
		models = append(models, model)
		responses = append(responses, response)
	}

	promptOptimization := batchPromptOptimization(payload, items)
	if err := validateGenerationBatchPromptOptimization(promptOptimization, items); err != nil {
		return GenerationBatchResponse{}, http.StatusBadRequest, err
	}
	promptOptimizationJSON := ""
	if promptOptimization != nil {
		encoded, marshalErr := json.Marshal(promptOptimization)
		if marshalErr != nil {
			return GenerationBatchResponse{}, http.StatusInternalServerError, fmt.Errorf("encoding generation batch prompt optimization: %w", marshalErr)
		}
		promptOptimizationJSON = string(encoded)
	}

	batch := domain.GenerationBatchModel{
		ID:                     batchID,
		ProjectID:              GenerationProjectIDForRequest(payload.ProjectID, payload.ScopeID),
		ConversationID:         payload.ConversationID,
		ScopeID:                payload.ScopeID,
		Kind:                   payload.Kind,
		Status:                 generationBatchStatusQueued,
		Total:                  len(items),
		Concurrency:            min(concurrency, len(items)),
		RequestedAt:            now,
		PromptOptimizationJSON: promptOptimizationJSON,
		CreatedAt:              now,
		UpdatedAt:              now,
	}
	if accepted == 0 {
		batch.Status = generationBatchStatusFailed
		batch.SettledAt = &now
	}
	if err := workflow.generationBatches.CreateGenerationBatch(batch, models); err != nil {
		return GenerationBatchResponse{}, http.StatusInternalServerError, err
	}

	response := GenerationBatchResponse{
		ID:       batchID,
		Status:   generationBatchStatusQueued,
		Total:    len(items),
		Accepted: accepted,
		Failed:   failed,
		Items:    responses,
	}
	if accepted == 0 {
		response.Status = generationBatchStatusFailed
		return response, http.StatusOK, nil
	}
	if failed > 0 {
		response.Status = generationBatchStatusPartial
	}
	workflow.startGenerationBatchRunner(batchID)
	return response, http.StatusOK, nil
}

// GetGenerationBatch returns the current state of a persisted batch.
func (workflow *GenerationService) GetGenerationBatch(batchID string) (GenerationBatchTasksResponse, bool, error) {
	if workflow == nil || workflow.generationBatches == nil {
		return GenerationBatchTasksResponse{}, false, fmt.Errorf("generation batch repository is unavailable")
	}
	batchID = strings.TrimSpace(batchID)
	if batchID == "" {
		return GenerationBatchTasksResponse{}, false, nil
	}
	batch, err := workflow.generationBatches.GetGenerationBatch(batchID)
	if err != nil {
		if repository.IsRecordNotFound(err) {
			return GenerationBatchTasksResponse{}, false, nil
		}
		return GenerationBatchTasksResponse{}, false, err
	}
	items, err := workflow.generationBatches.ListGenerationBatchItems(batchID)
	if err != nil {
		return GenerationBatchTasksResponse{}, false, err
	}
	tasks, err := workflow.generationTasks.ListByBatch(batchID)
	if err != nil {
		return GenerationBatchTasksResponse{}, false, err
	}
	return workflow.generationBatchTasksResponse(batch, items, tasks), true, nil
}

// ResumeGenerationBatch explicitly resumes work paused by server restart.
func (workflow *GenerationService) ResumeGenerationBatch(batchID string) (GenerationBatchTasksResponse, bool, error) {
	if workflow == nil || workflow.generationBatches == nil {
		return GenerationBatchTasksResponse{}, false, fmt.Errorf("generation batch repository is unavailable")
	}
	claimed, err := workflow.generationBatches.ResumeGenerationBatch(batchID)
	if err != nil {
		return GenerationBatchTasksResponse{}, false, err
	}
	if claimed {
		workflow.startGenerationBatchRunner(batchID)
	}
	return workflow.GetGenerationBatch(batchID)
}

// CancelGenerationBatch stops the queued remainder of a batch. Items that already
// own a generation task are left to the normal task cancel path.
func (workflow *GenerationService) CancelGenerationBatch(batchID string) (GenerationBatchTasksResponse, bool, error) {
	if workflow == nil || workflow.generationBatches == nil {
		return GenerationBatchTasksResponse{}, false, fmt.Errorf("generation batch repository is unavailable")
	}
	batchID = strings.TrimSpace(batchID)
	if batchID == "" {
		return GenerationBatchTasksResponse{}, false, nil
	}
	batch, err := workflow.generationBatches.GetGenerationBatch(batchID)
	if err != nil {
		if repository.IsRecordNotFound(err) {
			return GenerationBatchTasksResponse{}, false, nil
		}
		return GenerationBatchTasksResponse{}, false, err
	}
	if isSettledGenerationBatchStatus(batch.Status) {
		return GenerationBatchTasksResponse{}, false, nil
	}
	// Items that have begun submission may already incur charges; retain their results.
	cancelable, err := workflow.generationBatches.ListGenerationBatchItemsByStatuses(batchID, []string{
		generationBatchItemQueued,
		generationBatchItemOptimizing,
	})
	if err != nil {
		return GenerationBatchTasksResponse{}, false, err
	}
	itemIDs := make([]string, 0, len(cancelable))
	for _, item := range cancelable {
		itemIDs = append(itemIDs, item.ItemID)
	}
	if err := workflow.generationBatches.UpdateGenerationBatchItemsStatus(
		batchID,
		itemIDs,
		generationBatchItemCanceled,
		"批次已取消，未提交的项不再出图。",
	); err != nil {
		return GenerationBatchTasksResponse{}, false, err
	}
	now := time.Now().UTC()
	batch.CanceledAt = &now
	batch.UpdatedAt = now
	if err := workflow.generationBatches.UpdateGenerationBatch(batch); err != nil {
		return GenerationBatchTasksResponse{}, false, err
	}
	return workflow.GetGenerationBatch(batchID)
}

func (workflow *GenerationService) generationBatchTasksResponse(
	batch domain.GenerationBatchModel,
	items []domain.GenerationBatchItemModel,
	tasks []GenerationTaskRecord,
) GenerationBatchTasksResponse {
	tasksByID := make(map[string]GenerationTaskRecord, len(tasks))
	for _, task := range tasks {
		tasksByID[strings.TrimSpace(task.ID)] = task
	}
	records := make([]GenerationBatchItemRecord, 0, len(items))
	response := GenerationBatchTasksResponse{
		ID:    batch.ID,
		Total: batch.Total,
		Items: records,
		Tasks: GenerationTasksForClient(tasks),
	}
	if response.Total == 0 {
		response.Total = len(items)
	}
	settled := 0
	canceled := 0
	for _, item := range items {
		record := GenerationBatchItemRecord{
			ID:                 item.ItemID,
			Index:              item.BatchIndex,
			Status:             item.Status,
			TaskID:             item.GenerationTaskID,
			OptimizationTaskID: item.OptimizationTaskID,
			OptimizedPrompt:    item.OptimizedPrompt,
			OptimizationError:  item.OptimizationError,
			Message:            item.Message,
			Error:              item.Error,
			ErrorCode:          item.ErrorCode,
			Retryable:          item.Retryable,
			Attempts:           item.Attempts,
			UpdatedAt:          timestamp.FormatRFC3339Nano(item.UpdatedAt),
		}
		// 已绑定生成任务的项，其真实进度以任务状态为准：批次的阶段只描述
		// 「提交之前」，任务状态描述「提交之后」。
		if task, ok := tasksByID[strings.TrimSpace(item.GenerationTaskID)]; ok {
			record.Status = generationBatchItemStatusFromTask(item, task)
			if strings.TrimSpace(task.Message) != "" {
				record.Message = task.Message
			}
			if strings.TrimSpace(record.Error) == "" {
				record.Error = task.Error
			}
			if strings.TrimSpace(record.ErrorCode) == "" {
				record.ErrorCode = task.ErrorCode
			}
		}
		switch {
		case isFailedGenerationBatchItemStatus(record.Status):
			response.Failed++
			settled++
			if record.Status == generationBatchItemCanceled {
				canceled++
			}
		case isCompletedGenerationBatchItemStatus(record.Status):
			response.Completed++
			settled++
		case record.Status == generationBatchItemQueued:
			response.Queued++
		case record.Status == generationBatchItemOptimizing:
			response.Optimizing++
		default:
			response.Active++
		}
		records = append(records, record)
	}
	response.Items = records
	switch {
	case len(items) > 0 && settled == len(items):
		switch {
		case response.Completed == 0 && canceled == len(items):
			// 整批都是用户自己停掉的：这不是失败，标 failed 会误导。
			response.Status = generationBatchStatusCanceled
		case response.Completed == 0:
			response.Status = generationBatchStatusFailed
		case response.Failed > 0:
			response.Status = generationBatchStatusPartial
		default:
			response.Status = generationBatchStatusCompleted
		}
	case batch.Status == generationBatchStatusCanceled && response.Active == 0 && response.Queued == 0 && response.Optimizing == 0:
		response.Status = generationBatchStatusCanceled
	case batch.Status == generationBatchStatusPaused && (response.Queued > 0 || response.Optimizing > 0):
		response.Status = generationBatchStatusPaused
	case response.Active > 0 || response.Queued > 0 || response.Optimizing > 0:
		response.Status = generationBatchStatusRunning
	default:
		response.Status = batch.Status
	}
	return response
}

func generationBatchItemStatusFromTask(item domain.GenerationBatchItemModel, task GenerationTaskRecord) string {
	if strings.EqualFold(strings.TrimSpace(task.Status), generationBatchItemUncertain) {
		return generationBatchItemUncertain
	}
	// 用户取消优先于失败：它不是「出错了」，而是「别出了」，界面上的说法不一样。
	if isCanceledGenerationTaskStatus(task.Status) {
		return generationBatchItemCanceled
	}
	if isFailedGenerationBatchStatus(task.Status) {
		return generationBatchItemFailed
	}
	if isCompletedGenerationTaskStatus(task.Status) {
		return generationBatchItemCompleted
	}
	if status := strings.TrimSpace(item.Status); status == generationBatchItemUncertain {
		return status
	}
	return generationBatchItemSubmitted
}

func generationBatchItemRequest(
	payload GenerationBatchRequest,
	item GenerationBatchItemRequest,
	batchID string,
	index int,
) GenerationMessageRequest {
	request := item.Request
	request.BatchID = batchID
	request.BatchItemID = item.ID
	request.BatchIndex = index
	if strings.TrimSpace(request.Kind) == "" {
		request.Kind = payload.Kind
	}
	if strings.TrimSpace(request.ConversationID) == "" {
		request.ConversationID = payload.ConversationID
	}
	if strings.TrimSpace(request.ProjectID) == "" {
		request.ProjectID = strings.TrimSpace(payload.ProjectID)
	}
	if strings.TrimSpace(request.ScopeID) == "" {
		request.ScopeID = strings.TrimSpace(payload.ScopeID)
	}
	return request
}

// batchPromptOptimization takes the batch-wide optimization settings. They are
// uniform across the batch (the settings dialog submits one configuration), so
// the header stores a single snapshot instead of duplicating it per item.
func batchPromptOptimization(
	payload GenerationBatchRequest,
	items []GenerationBatchItemRequest,
) *GenerationPromptOptimizationRequest {
	if payload.PromptOptimization != nil {
		return payload.PromptOptimization
	}
	for _, item := range items {
		if item.Request.PromptOptimization != nil {
			return item.Request.PromptOptimization
		}
	}
	return nil
}

// validateGenerationBatchPromptOptimization rejects a batch whose items disagree
// about optimization settings.
//
// 批次只有一份优化快照，所以容不下两种配置：若调用方逐项传了不同配置，
// 静默采用第一份会让部分子项按别人的设置优化。宁可拒绝，也不猜。
func validateGenerationBatchPromptOptimization(
	chosen *GenerationPromptOptimizationRequest,
	items []GenerationBatchItemRequest,
) error {
	if chosen == nil {
		return nil
	}
	reference, err := json.Marshal(chosen)
	if err != nil {
		return fmt.Errorf("encoding generation batch prompt optimization: %w", err)
	}
	for _, item := range items {
		if item.Request.PromptOptimization == nil {
			continue
		}
		encoded, marshalErr := json.Marshal(item.Request.PromptOptimization)
		if marshalErr != nil {
			return fmt.Errorf("encoding generation batch item %q prompt optimization: %w", item.ID, marshalErr)
		}
		if string(encoded) != string(reference) {
			return fmt.Errorf("generation batch item %q uses a different promptOptimization than the batch", item.ID)
		}
	}
	return nil
}

func isFailedGenerationBatchItemStatus(status string) bool {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case generationBatchItemFailed, generationBatchItemCanceled, generationBatchItemUncertain:
		return true
	default:
		return false
	}
}

func isCompletedGenerationBatchItemStatus(status string) bool {
	return strings.EqualFold(strings.TrimSpace(status), generationBatchItemCompleted)
}

func isSettledGenerationBatchStatus(status string) bool {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case generationBatchStatusCompleted, generationBatchStatusPartial, generationBatchStatusFailed, generationBatchStatusCanceled:
		return true
	default:
		return false
	}
}

func isFailedGenerationBatchStatus(status string) bool {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "failed", "error", "cancelled", "canceled":
		return true
	default:
		return false
	}
}

func normalizeGenerationBatchItems(items []GenerationBatchItemRequest) ([]GenerationBatchItemRequest, error) {
	if len(items) == 0 {
		return nil, fmt.Errorf("generation batch requires at least one item")
	}
	if len(items) > maxGenerationBatchItems {
		return nil, fmt.Errorf("generation batch supports at most %d items", maxGenerationBatchItems)
	}
	normalized := make([]GenerationBatchItemRequest, len(items))
	seen := make(map[string]struct{}, len(items))
	for index, item := range items {
		item.ID = strings.TrimSpace(item.ID)
		if item.ID == "" {
			item.ID = fmt.Sprintf("item-%d", index+1)
		}
		if _, exists := seen[item.ID]; exists {
			return nil, fmt.Errorf("generation batch item id %q is duplicated", item.ID)
		}
		seen[item.ID] = struct{}{}
		normalized[index] = item
	}
	return normalized, nil
}
