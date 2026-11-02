package generation

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"sync/atomic"
	"time"

	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/textcompletion"
)

// StreamGenerationText streams a text generation request and persists the final task.
func (workflow *GenerationService) StreamGenerationText(
	ctx context.Context,
	payload GenerationMessageRequest,
	emit func(GenerationTextStreamEvent) error,
) (int, error) {
	if emit == nil {
		return http.StatusInternalServerError, fmt.Errorf("stream emitter is required")
	}

	payload.Kind = string(coregeneration.KindText)
	payload.ConversationID = strings.TrimSpace(payload.ConversationID)
	hasScopeFilter := strings.TrimSpace(payload.ScopeID) != ""
	payload.ScopeID = NormalizeGenerationConversationScopeID(payload.ScopeID)
	payload.ProjectID = GenerationProjectIDForRequest(payload.ProjectID, "")
	payload.Prompt = strings.TrimSpace(payload.Prompt)
	payload.RouteID = strings.TrimSpace(payload.RouteID)
	payload.FamilyID = strings.TrimSpace(payload.FamilyID)
	payload.VersionID = strings.TrimSpace(payload.VersionID)
	payload.Provider = strings.TrimSpace(payload.Provider)
	payload.TextExecutor = strings.ToLower(strings.TrimSpace(payload.TextExecutor))
	payload.ModelID = strings.TrimSpace(payload.ModelID)
	payload.Model = strings.TrimSpace(payload.Model)
	executor, routeID, model, selectionErr := textcompletion.ResolveRouteSelection(textcompletion.ExecutorType(payload.TextExecutor), payload.RouteID, payload.Model)
	if selectionErr != nil {
		return http.StatusBadRequest, selectionErr
	}
	payload.TextExecutor, payload.RouteID, payload.Model = string(executor), routeID, model
	if !textcompletion.ValidExecutor(executor) {
		return http.StatusBadRequest, fmt.Errorf("unknown text executor %q", executor)
	}

	if status, err := workflow.prepareTextPromptOptimization(ctx, &payload); err != nil {
		return status, err
	}
	payload.ReferenceURLs = []string{}
	payload.ReferenceAssetIDs = []string{}
	var sourceRefsErr error
	payload.SourceRefs, sourceRefsErr = normalizeContentSourceRefs(payload.SourceRefs)
	if sourceRefsErr != nil {
		return http.StatusForbidden, sourceRefsErr
	}
	payload.Params = NormalizeGenerationParams(payload.Params)
	if payload.Prompt == "" {
		return http.StatusBadRequest, fmt.Errorf("缺少 prompt")
	}
	if status, err := workflow.authorizeContentUse(ctx, "call", payload.SourceRefs); err != nil {
		return status, err
	}
	if workflow.shouldUseExecutorText(payload) {
		return workflow.streamGenerationTextWithExecutor(ctx, payload, hasScopeFilter, emit)
	}

	route, err := workflow.resolveGenerationRoute(payload)
	if err != nil {
		return http.StatusBadRequest, err
	}
	if route.Kind != coregeneration.KindText {
		return http.StatusBadRequest, fmt.Errorf("generation route is not a text route")
	}
	payload.Kind = string(route.Kind)
	payload.RouteID = route.ID
	payload.FamilyID = route.FamilyID
	payload.VersionID = route.VersionID
	payload.Provider = route.Provider
	if payload.Model == "" {
		payload.Model = route.Model
	}
	if payload.ModelID == "" {
		payload.ModelID = route.LegacyModelID
	}
	if err := workflow.requireGenerationRouteConfigured(route); err != nil {
		return http.StatusServiceUnavailable, err
	}

	conversation, status, err := workflow.resolveGenerationConversationWithScopeFilter(payload.ConversationID, payload.ScopeID, payload.Kind, hasScopeFilter)
	if err != nil {
		return status, err
	}
	payload.ConversationID = conversation.ID
	if payload.ProjectID == "" {
		payload.ProjectID = GenerationProjectIDFromScopeID(conversation.ScopeID)
	}
	if payload.ProjectName == "" {
		payload.ProjectName = workflow.generationProjectName(payload.ProjectID)
	}
	workflow.appendStudioUserTranscript(conversation, payload)

	provider, err := workflow.newGenerationProvider(route)
	if err != nil {
		return http.StatusServiceUnavailable, err
	}
	generationRequest, err := workflow.generationRequestFromMessage(payload, route, nil)
	if err != nil {
		return http.StatusBadRequest, err
	}

	taskID, err := workflow.generationTasks.idGenerator("generation")
	if err != nil {
		return http.StatusInternalServerError, err
	}
	initialResponse := GenerationMessageResponse{
		ID:      taskID,
		Role:    "assistant",
		Status:  "running",
		Message: "文本生成中...",
		Assets:  []GenerationAsset{},
		Usage:   GenerationUsage{},
	}
	task := GenerationTaskFromMessage(payload, route, initialResponse)
	if err := workflow.generationTasks.Upsert(task); err != nil {
		return http.StatusInternalServerError, err
	}
	_ = workflow.generationTasks.RecordAttempt(task.ID, "create", task.Status, task.Message, nil)

	if err := emit(GenerationTextStreamEvent{
		Type:           "start",
		TaskID:         task.ID,
		ConversationID: conversation.ID,
		Status:         task.Status,
		Message:        &initialResponse,
	}); err != nil {
		return http.StatusOK, err
	}

	runCtx, cancel := context.WithTimeout(ctx, generationRequestTimeout)
	defer cancel()

	streamProvider, ok := provider.(coregeneration.TextStreamProvider)
	if !ok {
		return workflow.generateGenerationTextWithoutStream(
			runCtx,
			provider,
			generationRequest,
			task,
			conversation,
			payload.PromptOptimizationMeta,
			emit,
		)
	}
	stream, err := streamProvider.GenerateTextStream(runCtx, generationRequest)
	if err != nil {
		if errors.Is(err, coregeneration.ErrTextStreamingUnsupported) {
			return workflow.generateGenerationTextWithoutStream(
				runCtx,
				provider,
				generationRequest,
				task,
				conversation,
				payload.PromptOptimizationMeta,
				emit,
			)
		}
		message := workflow.persistTextStreamFailure(task, "", err)
		workflow.appendStudioAssistantTranscript(conversation, message)
		return http.StatusOK, emit(GenerationTextStreamEvent{
			Type:           "error",
			TaskID:         task.ID,
			ConversationID: conversation.ID,
			Status:         "failed",
			Error:          err.Error(),
		})
	}
	defer stream.Close()

	/*
	 * 上游不吭声时主动收口。
	 * counter 记录当前这轮等待用的是哪一段阈值，用于超时后给用户一句能看懂的原因。
	 */
	var stallTimedOut atomic.Bool
	var stallWindow atomic.Int64
	stallTimer := time.AfterFunc(textStreamFirstTokenTimeout, func() {
		stallWindow.Store(int64(textStreamFirstTokenTimeout))
		stallTimedOut.Store(true)
		cancel()
	})
	defer stallTimer.Stop()

	var builder strings.Builder
	usage := GenerationUsage{}
	for {
		event, err := stream.Recv()
		if err == io.EOF {
			break
		}
		if err != nil {
			if stallTimedOut.Load() {
				seconds := int(time.Duration(stallWindow.Load()) / time.Second)
				if seconds == int(textStreamFirstTokenTimeout/time.Second) {
					err = fmt.Errorf("上游模型 %d 秒没有返回任何内容，已中断。常见原因：额度不足、密钥失效或上游排队。", seconds)
				} else {
					err = fmt.Errorf("上游模型停顿超过 %d 秒，已中断。可以让模型重新生成，或换一个更快的模型。", seconds)
				}
			}
			partialText := builder.String()
			message := workflow.persistTextStreamFailure(task, partialText, err, usage)
			workflow.appendStudioAssistantTranscript(conversation, message)
			return http.StatusOK, emit(GenerationTextStreamEvent{
				Type:           "error",
				TaskID:         task.ID,
				ConversationID: conversation.ID,
				Status:         "failed",
				Error:          err.Error(),
			})
		}
		// 有内容回来就按「断流」阈值重新计时：慢模型不算卡死。
		stallWindow.Store(int64(textStreamIdleTimeout))
		stallTimer.Reset(textStreamIdleTimeout)
		if event.Usage != nil {
			usage = GenerationUsage{
				InputTokens:     event.Usage.InputTokens,
				OutputTokens:    event.Usage.OutputTokens,
				TotalTokens:     event.Usage.TotalTokens,
				ReasoningTokens: event.Usage.ReasoningTokens,
				CachedTokens:    event.Usage.CachedTokens,
			}
		}
		if event.Delta != "" {
			builder.WriteString(event.Delta)
			if err := emit(GenerationTextStreamEvent{
				Type:           "delta",
				TaskID:         task.ID,
				ConversationID: conversation.ID,
				Delta:          event.Delta,
				Status:         "running",
			}); err != nil {
				return http.StatusOK, err
			}
		}
		if event.Done {
			break
		}
	}

	validated, err := mergeStoryboardChanges(payload.PromptOptimizationMeta, builder.String())
	if err != nil {
		return workflow.failStoryboardOptimization(task, conversation, err, emit)
	}
	text, err := workflow.finalizeStoryboardOptimization(ctx, payload.PromptOptimizationMeta, task.ID, validated)
	if err != nil {
		return workflow.failStoryboardOptimization(task, conversation, err, emit)
	}
	message := "文本生成已完成。"
	if strings.TrimSpace(text) == "" {
		message = "文本生成已完成，但未返回文本。"
	}
	completedResponse := GenerationMessageResponse{
		ID:      task.ID,
		Role:    "assistant",
		Status:  "completed",
		Message: message,
		Text:    text,
		Assets:  []GenerationAsset{},
		Usage:   usage,
	}
	return workflow.finishGenerationTextTask(task, conversation, completedResponse, emit)
}

func (workflow *GenerationService) shouldUseExecutorText(payload GenerationMessageRequest) bool {
	switch textcompletion.ExecutorType(payload.TextExecutor) {
	case textcompletion.ExecutorCodex, textcompletion.ExecutorDSH, textcompletion.ExecutorCodeBuddy:
		return true
	case textcompletion.ExecutorRoute:
		return false
	case "", textcompletion.ExecutorAuto:
		if workflow == nil || workflow.textCompletion == nil {
			return false
		}
		_, err := workflow.resolveConfiguredTextRoute(payload.RouteID)
		return err != nil
	default:
		return false
	}
}

func (workflow *GenerationService) streamGenerationTextWithExecutor(
	ctx context.Context,
	payload GenerationMessageRequest,
	hasScopeFilter bool,
	emit func(GenerationTextStreamEvent) error,
) (int, error) {
	executor := textcompletion.ExecutorType(payload.TextExecutor)
	if executor == "" {
		executor = textcompletion.ExecutorAuto
	}
	if executor != textcompletion.ExecutorAuto && !textcompletion.IsLocalExecutor(executor) {
		return http.StatusBadRequest, fmt.Errorf("unknown text executor %q", payload.TextExecutor)
	}

	conversation, status, err := workflow.resolveGenerationConversationWithScopeFilter(
		payload.ConversationID,
		payload.ScopeID,
		string(coregeneration.KindText),
		hasScopeFilter,
	)
	if err != nil {
		return status, err
	}
	payload.ConversationID = conversation.ID
	if payload.ProjectID == "" {
		payload.ProjectID = GenerationProjectIDFromScopeID(conversation.ScopeID)
	}
	if payload.ProjectName == "" {
		payload.ProjectName = workflow.generationProjectName(payload.ProjectID)
	}
	workflow.appendStudioUserTranscript(conversation, payload)

	taskID, err := workflow.generationTasks.idGenerator("generation")
	if err != nil {
		return http.StatusInternalServerError, err
	}
	initialResponse := GenerationMessageResponse{
		ID:      taskID,
		Role:    "assistant",
		Status:  "running",
		Message: "Agent 文本生成中...",
		Assets:  []GenerationAsset{},
		Usage:   GenerationUsage{},
	}
	requestModel := strings.TrimSpace(payload.Model)
	displayModel := firstNonEmpty(requestModel, string(executor))
	payload.Model = displayModel
	route := coregeneration.ModelRoute{
		ID:        string(executor) + "/text",
		FamilyID:  string(executor) + "-text",
		VersionID: string(executor) + "-text",
		Label:     string(executor),
		Kind:      coregeneration.KindText,
		Provider:  string(executor),
		Model:     displayModel,
		Status:    coregeneration.RouteStatusAvailable,
	}
	task := GenerationTaskFromMessage(payload, route, initialResponse)
	if err := workflow.generationTasks.Upsert(task); err != nil {
		return http.StatusInternalServerError, err
	}
	_ = workflow.generationTasks.RecordAttempt(task.ID, "create", task.Status, task.Message, nil)
	if err := emit(GenerationTextStreamEvent{
		Type:           "start",
		TaskID:         task.ID,
		ConversationID: conversation.ID,
		Status:         task.Status,
		Message:        &initialResponse,
	}); err != nil {
		return http.StatusOK, err
	}

	text, err := workflow.CompleteText(ctx, TextCompletionRequest{
		Prompt:            payload.Prompt,
		SystemInstruction: stringGenerationParam(payload.Params, "system_instruction"),
		Executor:          executor,
		Model:             requestModel,
		Params:            payload.Params,
	})
	if err != nil {
		message := workflow.persistTextStreamFailure(task, "", err)
		workflow.appendStudioAssistantTranscript(conversation, message)
		return http.StatusOK, emit(GenerationTextStreamEvent{
			Type:           "error",
			TaskID:         task.ID,
			ConversationID: conversation.ID,
			Status:         "failed",
			Error:          err.Error(),
		})
	}
	text, err = mergeStoryboardChanges(payload.PromptOptimizationMeta, text)
	if err != nil {
		return workflow.failStoryboardOptimization(task, conversation, err, emit)
	}
	text, err = workflow.finalizeStoryboardOptimization(ctx, payload.PromptOptimizationMeta, task.ID, text)
	if err != nil {
		return workflow.failStoryboardOptimization(task, conversation, err, emit)
	}
	completedResponse := GenerationMessageResponse{
		ID:      task.ID,
		Role:    "assistant",
		Status:  "completed",
		Message: "文本生成已完成。",
		Text:    text,
		Assets:  []GenerationAsset{},
		Usage:   GenerationUsage{},
	}
	return workflow.finishGenerationTextTask(task, conversation, completedResponse, emit)
}

func stringGenerationParam(params map[string]any, name string) string {
	if params == nil {
		return ""
	}
	value, _ := params[name].(string)
	return strings.TrimSpace(value)
}

func (workflow *GenerationService) prepareTextPromptOptimization(
	ctx context.Context,
	payload *GenerationMessageRequest,
) (int, error) {
	if payload == nil || payload.PromptOptimization == nil {
		return http.StatusOK, nil
	}
	if status, err := workflow.resolveGenerationPromptReferences(ctx, payload); err != nil {
		return status, err
	}
	optimization := NormalizeGenerationPromptOptimizationRequest(payload.PromptOptimization)
	if err := workflow.validatePromptOptimization(optimization); err != nil {
		return http.StatusBadRequest, err
	}
	source := payload.Prompt
	meta := workflow.buildPromptOptimizationMeta(ctx, payload, optimization, source, promptOptimizationOriginPanel)
	if meta != nil && meta.ContextError != nil {
		return http.StatusInternalServerError, meta.ContextError
	}
	previousContext := ""
	if meta != nil {
		payload.PromptOptimizationMeta = meta
		previousContext = meta.PreviousContext
	}
	// Video optimization always takes its base instruction from the backend
	// VIDEO_PROMPT_OPTIMIZE entry; the client no longer sends a competing copy.
	if strings.EqualFold(optimization.TargetKind, "video") || isVideoGenerationRequest(*payload) {
		payload.Params = withSystemInstruction(payload.Params, videoPromptOptimizationSystemInstruction())
	}
	payload.Prompt = storyboardOptimizationPrompt(promptOptimizationUserPrompt(optimization, source, previousContext), meta)
	payload.PromptOptimization = nil
	return http.StatusOK, nil
}

func (workflow *GenerationService) persistTextStreamFailure(task GenerationTaskRecord, partialText string, failure error, usage ...GenerationUsage) GenerationMessageResponse {
	messageResponse := FailedGenerationResponse(task.ID, failure)
	messageResponse.Text = partialText
	if len(usage) > 0 {
		messageResponse.Usage = usage[0]
	}
	failedTask := GenerationTaskWithMessage(task, messageResponse)
	if err := workflow.generationTasks.Upsert(failedTask); err != nil {
		slog.Error("generation text stream failure could not be saved", "task_id", task.ID, "error", err)
		return messageResponse
	}
	_ = workflow.generationTasks.RecordAttempt(task.ID, "create", messageResponse.Status, messageResponse.Message, failure)
	return messageResponse
}

func (workflow *GenerationService) generateGenerationTextWithoutStream(
	ctx context.Context,
	provider coregeneration.Provider,
	request coregeneration.Request,
	task GenerationTaskRecord,
	conversation GenerationConversationRecord,
	meta *GenerationPromptOptimizationMeta,
	emit func(GenerationTextStreamEvent) error,
) (int, error) {
	response, err := workflow.generateWithProvider(
		ctx,
		provider,
		request,
		generationProviderLogContext{Action: "create", TaskID: task.ID},
	)
	if err != nil {
		message := workflow.persistTextStreamFailure(task, "", err)
		workflow.appendStudioAssistantTranscript(conversation, message)
		return http.StatusOK, emit(GenerationTextStreamEvent{
			Type:           "error",
			TaskID:         task.ID,
			ConversationID: conversation.ID,
			Status:         "failed",
			Error:          err.Error(),
		})
	}

	response.ID = task.ID
	completedResponse := GenerationResponseFromCore(response, string(coregeneration.KindText))
	completedResponse.ID = task.ID
	completedResponse.Text, err = mergeStoryboardChanges(meta, completedResponse.Text)
	if err != nil {
		return workflow.failStoryboardOptimization(task, conversation, err, emit)
	}
	completedResponse.Text, err = workflow.finalizeStoryboardOptimization(ctx, meta, task.ID, completedResponse.Text)
	if err != nil {
		return workflow.failStoryboardOptimization(task, conversation, err, emit)
	}
	return workflow.finishGenerationTextTask(task, conversation, completedResponse, emit)
}

func (workflow *GenerationService) failStoryboardOptimization(
	task GenerationTaskRecord,
	conversation GenerationConversationRecord,
	failure error,
	emit func(GenerationTextStreamEvent) error,
) (int, error) {
	message := workflow.persistTextStreamFailure(task, "", failure)
	workflow.appendStudioAssistantTranscript(conversation, message)
	return http.StatusOK, emit(GenerationTextStreamEvent{
		Type: "error", TaskID: task.ID, ConversationID: conversation.ID,
		Status: "failed", Error: failure.Error(),
	})
}

func (workflow *GenerationService) finishGenerationTextTask(
	task GenerationTaskRecord,
	conversation GenerationConversationRecord,
	completedResponse GenerationMessageResponse,
	emit func(GenerationTextStreamEvent) error,
) (int, error) {
	completedTask := GenerationTaskWithMessage(task, completedResponse)
	if err := workflow.generationTasks.Upsert(completedTask); err != nil {
		completedResponse.Message = AppendStorageWarning(completedResponse.Message, err)
	} else {
		_ = workflow.generationTasks.RecordAttempt(task.ID, "create", completedResponse.Status, completedResponse.Message, nil)
	}
	workflow.appendStudioAssistantTranscript(conversation, completedResponse)

	return http.StatusOK, emit(GenerationTextStreamEvent{
		Type:           "done",
		TaskID:         task.ID,
		ConversationID: conversation.ID,
		Status:         completedResponse.Status,
		Message:        &completedResponse,
		Usage:          &completedResponse.Usage,
	})
}
