package generation

import (
	"context"
	"fmt"
	"net/http"
	"regexp"
	"strings"

	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/instructions/pkg/official"
	docs "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/documents"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/prompttemplates"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/textcompletion"
)

// promptOptimizationTemplateID is the editable template that owns the optimizer
// system prompt. The constant below only supplies the built-in default content.
const promptOptimizationTemplateID = "PROMPT_OPTIMIZE"

// videoPromptOptimizationTemplateID owns the video-only optimizer prompt.
// Video generation gets its own template because a shot prompt is a single
// timeline with camera, duration and mood parameters, not a still image.
const videoPromptOptimizationTemplateID = "VIDEO_PROMPT_OPTIMIZE"

var videoPromptOptimizationSystemInstructionText = func() string {
	instruction, err := official.InstructionByID(context.Background(), videoPromptOptimizationTemplateID)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(instruction.Body)
}()

const promptOptimizationSystemInstructionText = `你是提示词优化助手，负责把“用户的输入”改写成一条可直接用于生成的高质量提示词。
以“优化 prompt”为风格基准，把其中的媒介、画风和质量要求融入改写结果。
保留“用户的输入”中的主体、动作、场景等核心内容，不要引入无关的新主体。
严格保持原有媒介与画风（如 2D 动漫、插画、写实摄影等），不得改成另一种风格方向。
如果给出了“额外要求”，改写时必须一并满足；与“优化 prompt”冲突时以“额外要求”为准。

以下是不可协商的硬约束，改写时必须逐字保留原意，不得删除、弱化、合并或改写：
- 数量与版面：几个视图、左中右布局、几格细节条、画面比例。
- 否定约束：无头、不画脸、只出现一个头、无文字、无水印、无场景、无背景、不要多余人物。
- 角色身份：年龄、脸型、发型与长度、肤色、服装主色、配饰数量与位置。
禁止把否定句改成肯定句，禁止省略“不”“无”“禁止”“只允许”这类限定词，禁止用“简洁”“干净”等模糊说法替代具体约束。
如果原文写了“身体视图不画头”，改写后必须仍然明确写出“身体视图不画头”。

只输出优化后的提示词正文，不要任何解释、标题、寒暄、标签、Markdown、代码块、JSON、思考过程或额外信息。`
const promptOptimizationConversationKindLabel = "提示词生成"

// NormalizeGenerationPromptOptimizationRequest trims prompt optimization settings.
func NormalizeGenerationPromptOptimizationRequest(request *GenerationPromptOptimizationRequest) *GenerationPromptOptimizationRequest {
	if request == nil {
		return nil
	}
	normalized := *request
	normalized.ConversationID = strings.TrimSpace(normalized.ConversationID)
	normalized.ScopeID = strings.TrimSpace(normalized.ScopeID)
	normalized.ConversationTitle = strings.TrimSpace(normalized.ConversationTitle)
	normalized.ProjectID = GenerationProjectIDForRequest(normalized.ProjectID, "")
	normalized.CapabilityID = strings.TrimSpace(normalized.CapabilityID)
	normalized.Executor = strings.ToLower(strings.TrimSpace(normalized.Executor))
	normalized.RouteID = strings.TrimSpace(normalized.RouteID)
	normalized.Model = strings.TrimSpace(normalized.Model)
	normalized.ReferenceID = strings.TrimSpace(normalized.ReferenceID)
	normalized.ReferenceName = strings.TrimSpace(normalized.ReferenceName)
	normalized.ReferencePrompt = strings.TrimSpace(normalized.ReferencePrompt)
	normalized.Instructions = strings.TrimSpace(normalized.Instructions)
	normalized.TargetKind = strings.ToLower(strings.TrimSpace(normalized.TargetKind))
	normalized.HistorySessionID = strings.TrimSpace(normalized.HistorySessionID)
	normalized.Params = NormalizeGenerationParams(normalized.Params)
	return &normalized
}

// ValidateGenerationPromptOptimizationRequest validates prompt optimization settings.
func ValidateGenerationPromptOptimizationRequest(request *GenerationPromptOptimizationRequest) error {
	if request == nil {
		return nil
	}
	if request.TargetKind != "video" && request.ReferenceID == "" && request.ReferencePrompt == "" {
		return fmt.Errorf("缺少提示词优化参考内容")
	}
	executor, routeID, model, err := textcompletion.ResolveRouteSelection(textcompletion.ExecutorType(request.Executor), request.RouteID, request.Model)
	if err != nil {
		return err
	}
	request.Executor, request.RouteID, request.Model = string(executor), routeID, model
	if !textcompletion.ValidExecutor(executor) {
		return fmt.Errorf("unknown text executor %q", request.Executor)
	}
	switch request.TargetKind {
	case "", "image", "video", "audio", "text":
	default:
		return fmt.Errorf("unknown prompt optimization target kind %q", request.TargetKind)
	}
	// Agent-backed executors bring their own model, so no generation route is
	// required — and asking for one would reject a valid agent-only setup.
	if textcompletion.IsLocalExecutor(textcompletion.ExecutorType(request.Executor)) {
		return nil
	}
	if request.RouteID == "" {
		return nil
	}
	route, ok := coregeneration.FindRoute(request.RouteID)
	if !ok {
		return fmt.Errorf("unknown generation route %q", request.RouteID)
	}
	if route.Kind != coregeneration.KindText {
		return fmt.Errorf("generation route %q is not a text route", route.ID)
	}
	return nil
}

// CreatePromptOptimizedGenerationMessage optimizes a prompt through a persisted
// text generation task, then submits media generation with the optimized prompt.
func (workflow *GenerationService) CreatePromptOptimizedGenerationMessage(
	ctx context.Context,
	payload generationMessageRequest,
) (GenerationOptimizeAndGenerateResponse, int, error) {
	payload.Kind = strings.TrimSpace(payload.Kind)
	payload.ConversationID = strings.TrimSpace(payload.ConversationID)
	hasScopeFilter := strings.TrimSpace(payload.ScopeID) != ""
	payload.ScopeID = NormalizeGenerationConversationScopeID(payload.ScopeID)
	payload.ProjectID = GenerationProjectIDForRequest(payload.ProjectID, "")
	if payload.ProjectID == "" && payload.NotificationTarget != nil {
		payload.ProjectID = GenerationProjectIDForRequest(payload.NotificationTarget.ProjectID, "")
	}
	if err := workflow.freezeProjectStyle(&payload); err != nil {
		return GenerationOptimizeAndGenerateResponse{}, http.StatusBadRequest, err
	}
	payload.Prompt = strings.TrimSpace(payload.Prompt)
	payload.RouteID = strings.TrimSpace(payload.RouteID)
	payload.FamilyID = strings.TrimSpace(payload.FamilyID)
	payload.VersionID = strings.TrimSpace(payload.VersionID)
	payload.Provider = strings.TrimSpace(payload.Provider)
	payload.ModelID = strings.TrimSpace(payload.ModelID)
	payload.Model = strings.TrimSpace(payload.Model)
	payload.AssetTitle = strings.TrimSpace(payload.AssetTitle)
	if status, err := workflow.resolveGenerationPromptReferences(ctx, &payload); err != nil {
		return GenerationOptimizeAndGenerateResponse{}, status, err
	}
	payload.PromptSupplements = NormalizeGenerationPromptSupplements(payload.PromptSupplements)
	payload.ReferenceURLs = CompactStrings(payload.ReferenceURLs)
	payload.ReferenceAssetIDs = CompactStrings(payload.ReferenceAssetIDs)
	payload.ReferenceBindings = normalizeGenerationReferenceBindings(payload.ReferenceBindings)
	var sourceRefsErr error
	payload.SourceRefs, sourceRefsErr = normalizeContentSourceRefs(payload.SourceRefs)
	if sourceRefsErr != nil {
		return GenerationOptimizeAndGenerateResponse{}, http.StatusForbidden, sourceRefsErr
	}
	payload.PromptOptimization = NormalizeGenerationPromptOptimizationRequest(payload.PromptOptimization)
	if payload.PromptOptimization == nil {
		return GenerationOptimizeAndGenerateResponse{}, http.StatusBadRequest, fmt.Errorf("缺少 promptOptimization")
	}
	if err := workflow.validatePromptOptimization(payload.PromptOptimization); err != nil {
		return GenerationOptimizeAndGenerateResponse{}, http.StatusBadRequest, err
	}
	if err := workflow.applyGenerationDocumentContext(&payload); err != nil {
		return GenerationOptimizeAndGenerateResponse{}, http.StatusBadRequest, err
	}
	if payload.AssetTitle == "" {
		payload.AssetTitle = generationAssetTitleFromNotificationTarget(payload.NotificationTarget)
	}
	// 补充提示词是「追加」而不是「改写材料」：版式、服装、无文字这类硬约束
	// 一旦被润色就等于没约束，所以它们不并进「用户的输入」，而是留给
	// CreateGenerationMessage 在优化结果之后原样追加（与批量入口一致）。
	if !sameLegacyFrameReference(payload) {
		payload.ReferenceURLs = uniqueCompactStrings(payload.ReferenceURLs)
		payload.ReferenceAssetIDs = uniqueCompactStrings(payload.ReferenceAssetIDs)
	}
	if payload.Kind == "" && payload.RouteID == "" && payload.ModelID == "" {
		payload.Kind = string(coregeneration.KindImage)
	}
	payload.Params = NormalizeGenerationParams(payload.Params)
	if payload.Prompt == "" {
		return GenerationOptimizeAndGenerateResponse{}, http.StatusBadRequest, fmt.Errorf("缺少 prompt")
	}
	if status, err := workflow.authorizeContentUse(ctx, "call", payload.SourceRefs); err != nil {
		return GenerationOptimizeAndGenerateResponse{}, status, err
	}

	route, err := workflow.resolveGenerationRoute(payload)
	if err != nil {
		return GenerationOptimizeAndGenerateResponse{}, http.StatusBadRequest, err
	}
	if route.Kind == coregeneration.KindText {
		return GenerationOptimizeAndGenerateResponse{}, http.StatusBadRequest, fmt.Errorf("优化并生成需要图片、视频或音频生成路由")
	}
	payload.Kind = string(route.Kind)
	if payload.ProjectStyle != nil && route.Kind != coregeneration.KindImage {
		return GenerationOptimizeAndGenerateResponse{}, http.StatusBadRequest, fmt.Errorf("项目风格仅适用于图片生成")
	}
	styleReferenceCheck := payload
	styleReferenceCheck.ReferenceAssetIDs = append([]string(nil), payload.ReferenceAssetIDs...)
	if err := workflow.addProjectStyleReferences(&styleReferenceCheck, route); err != nil {
		return GenerationOptimizeAndGenerateResponse{}, http.StatusBadRequest, err
	}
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
	if err := validateGenerationStoryboardTiming(payload, route); err != nil {
		return GenerationOptimizeAndGenerateResponse{}, http.StatusBadRequest, err
	}
	if err := workflow.requireGenerationRouteConfigured(route); err != nil {
		return GenerationOptimizeAndGenerateResponse{}, http.StatusServiceUnavailable, err
	}
	if !textcompletion.IsLocalExecutor(textcompletion.ExecutorType(payload.PromptOptimization.Executor)) {
		if _, err := workflow.resolveConfiguredTextRoute(payload.PromptOptimization.RouteID); err != nil {
			return GenerationOptimizeAndGenerateResponse{}, http.StatusServiceUnavailable, err
		}
	}

	conversation, status, err := workflow.resolveGenerationConversationWithScopeFilter(payload.ConversationID, payload.ScopeID, payload.Kind, hasScopeFilter)
	if err != nil {
		return GenerationOptimizeAndGenerateResponse{}, status, err
	}
	payload.ConversationID = conversation.ID
	if payload.ProjectID == "" {
		payload.ProjectID = GenerationProjectIDFromScopeID(conversation.ScopeID)
	}
	references, err := workflow.resolveGenerationReferences(route, payload)
	if err != nil {
		return GenerationOptimizeAndGenerateResponse{}, http.StatusBadRequest, err
	}
	if route.Kind == coregeneration.KindVideo && (GenerationResourceTypeForRequest(payload) == "storyboard" || docs.HasStoryboardSegment(payload.Prompt)) {
		mediaRequest, err := workflow.generationRequestFromMessage(payload, route, references)
		if err != nil {
			return GenerationOptimizeAndGenerateResponse{}, http.StatusBadRequest, err
		}
		if err := coregeneration.ValidateRequestForRoute(mediaRequest, route); err != nil {
			return GenerationOptimizeAndGenerateResponse{}, http.StatusBadRequest, err
		}
	}

	optimization, optimizedPrompt, status, err := workflow.createPromptOptimizationHistoryTask(ctx, payload, conversation)
	if err != nil {
		return GenerationOptimizeAndGenerateResponse{}, status, err
	}

	generationPayload := payload
	generationPayload.Prompt = optimizedPrompt
	generationPayload.PromptOptimization = nil
	if !hasScopeFilter {
		generationPayload.ScopeID = ""
	}
	generationResponse, status, err := workflow.CreateGenerationMessage(ctx, generationPayload)
	if err != nil {
		return GenerationOptimizeAndGenerateResponse{}, status, err
	}

	return GenerationOptimizeAndGenerateResponse{
		Optimization:    optimization,
		Generation:      generationResponse,
		OptimizedPrompt: optimizedPrompt,
	}, http.StatusOK, nil
}

func (workflow *GenerationService) createPromptOptimizationHistoryTask(
	ctx context.Context,
	generationPayload generationMessageRequest,
	generationConversation GenerationConversationRecord,
) (GenerationMessageResponse, string, int, error) {
	optimization := generationPayload.PromptOptimization
	if optimization == nil {
		return GenerationMessageResponse{}, "", http.StatusBadRequest, fmt.Errorf("缺少 promptOptimization")
	}

	conversationID := strings.TrimSpace(optimization.ConversationID)
	scopeID := strings.TrimSpace(optimization.ScopeID)
	if scopeID == "" {
		scopeID = generationConversation.ScopeID
	}
	scopeID = NormalizeGenerationConversationScopeID(scopeID)
	projectID := GenerationProjectIDForRequest(optimization.ProjectID, "")
	if projectID == "" {
		projectID = generationPayload.ProjectID
	}
	conversationTitle := strings.TrimSpace(optimization.ConversationTitle)
	if conversationID == "" && projectID != "" {
		conversationID = projectID + "-text"
		if scopeID == defaultGenerationConversationScopeID {
			scopeID = agentGenerationConversationScopeID
		}
	}
	if conversationID != "" && conversationTitle == "" {
		conversationTitle = promptOptimizationConversationTitle(projectID)
	}
	if conversationID != "" {
		if _, status, err := workflow.CreateGenerationConversation(CreateGenerationConversationRequest{
			ID:      conversationID,
			ScopeID: scopeID,
			Kind:    string(coregeneration.KindText),
			Title:   conversationTitle,
		}); err != nil {
			return GenerationMessageResponse{}, "", status, err
		}
	}

	source := generationPayload.Prompt
	origin := promptOptimizationOriginOptimizeAndGenerate
	if strings.TrimSpace(generationPayload.BatchID) != "" {
		origin = promptOptimizationOriginBatch
	}
	meta := workflow.buildPromptOptimizationMeta(ctx, &generationPayload, optimization, source, origin)
	if meta != nil && meta.ContextError != nil {
		return GenerationMessageResponse{}, "", http.StatusInternalServerError, meta.ContextError
	}
	previousContext := ""
	if meta != nil {
		previousContext = meta.PreviousContext
	}

	textPayload := generationMessageRequest{
		Kind:                   string(coregeneration.KindText),
		ConversationID:         conversationID,
		ScopeID:                scopeID,
		ProjectID:              projectID,
		DocumentID:             generationPayload.DocumentID,
		SectionID:              generationPayload.SectionID,
		CapabilityID:           firstNonEmpty(optimization.CapabilityID, generationPayload.CapabilityID),
		TextExecutor:           optimization.Executor,
		RouteID:                optimization.RouteID,
		Model:                  optimization.Model,
		Prompt:                 storyboardOptimizationPrompt(promptOptimizationUserPrompt(optimization, source, previousContext), meta),
		Params:                 promptOptimizationParamsForMedia(optimization.Params, generationPayload),
		PromptOptimizationMeta: meta,
		ReferenceURLs:          []string{},
		ReferenceAssetIDs:      []string{},
		SourceRefs:             generationPayload.SourceRefs,
	}

	var finalMessage *GenerationMessageResponse
	var failedMessage string
	status, err := workflow.StreamGenerationText(ctx, textPayload, func(event GenerationTextStreamEvent) error {
		if event.Type == "done" && event.Message != nil {
			message := *event.Message
			finalMessage = &message
		}
		if event.Type == "error" {
			failedMessage = strings.TrimSpace(event.Error)
		}
		return nil
	})
	if err != nil {
		return GenerationMessageResponse{}, "", status, err
	}
	if finalMessage == nil {
		if failedMessage == "" {
			failedMessage = "提示词优化未返回内容"
		}
		return GenerationMessageResponse{}, "", http.StatusBadGateway, fmt.Errorf("%s", failedMessage)
	}
	optimizedPrompt := cleanPromptOptimizationOutput(finalMessage.Text)
	if optimizedPrompt == "" {
		optimizedPrompt = cleanPromptOptimizationOutput(finalMessage.Message)
	}
	if optimizedPrompt == "" {
		return *finalMessage, "", http.StatusBadGateway, fmt.Errorf("提示词优化未返回内容")
	}
	finalMessage.Text = optimizedPrompt
	if task, ok, err := workflow.generationTasks.Get(finalMessage.ID); err == nil && ok {
		if err := workflow.generationTasks.Upsert(GenerationTaskWithMessage(task, *finalMessage)); err != nil {
			finalMessage.Message = AppendStorageWarning(finalMessage.Message, err)
		}
	}
	return *finalMessage, optimizedPrompt, http.StatusOK, nil
}

func promptOptimizationConversationTitle(projectID string) string {
	projectName := strings.TrimSpace(projectID)
	if projectName == "" {
		projectName = "项目"
	}
	return projectName + " · " + promptOptimizationConversationKindLabel
}

// promptOptimizationUserPrompt assembles the optimizer message. The reference
// entry is the style baseline, the optional instructions carry per-run extra
// requirements, the optional previous context is read-only continuity input,
// and “用户的输入” is the prompt that actually gets rewritten.
//
// 补充提示词（版式、服装、否定约束这类不能被润色掉的内容）不在这里：它们在
// 优化完成后由 CreateGenerationMessage 原样追加，优化器看不到、也改不动。
func promptOptimizationUserPrompt(request *GenerationPromptOptimizationRequest, currentPrompt string, previousContext string) string {
	current := strings.TrimSpace(currentPrompt)
	referencePrompt := ""
	instructions := ""
	if request != nil {
		referencePrompt = strings.TrimSpace(request.ReferencePrompt)
		instructions = strings.TrimSpace(request.Instructions)
	}
	builder := strings.Builder{}
	builder.WriteString("优化 prompt：\n")
	builder.WriteString(referencePrompt)
	builder.WriteString("\n")
	if instructions != "" {
		builder.WriteString("\n额外要求：\n")
		builder.WriteString(instructions)
		builder.WriteString("\n")
	}
	if previous := strings.TrimSpace(previousContext); previous != "" {
		builder.WriteString("\n上一段剧情参考（上一个镜头的历史内容，仅用于衔接）：\n")
		builder.WriteString(previous)
		builder.WriteString("\n")
	}
	builder.WriteString("\n用户的输入：\n")
	builder.WriteString(current)
	builder.WriteString("\n\n请按“优化 prompt”的风格和质量要求改写“用户的输入”，只输出优化后的提示词正文，不要任何解释或额外内容。")
	return strings.TrimSpace(builder.String())
}

func cleanPromptOptimizationOutput(value string) string {
	text := strings.TrimSpace(stripPromptOptimizationThinkTags(value))
	text = stripPromptOptimizationCodeFence(text)
	text = stripPromptOptimizationLabel(text)
	text = stripPromptOptimizationCodeFence(text)
	return strings.TrimSpace(text)
}

var (
	promptOptimizationThinkPattern     = regexp.MustCompile(`(?is)<think>.*?</think>`)
	promptOptimizationOpenThinkPattern = regexp.MustCompile(`(?is)<think>.*$`)
	promptOptimizationOpenFencePattern = regexp.MustCompile("^```[^\n]*\n")
	promptOptimizationLabelPattern     = regexp.MustCompile(`(?i)^[#*\s>_-]*(?:优化后的?提示词|优化后 prompt|optimized prompt|优化 prompt|提示词|prompt)\s*[:：]\s*[*\s]*`)
)

func stripPromptOptimizationThinkTags(value string) string {
	text := promptOptimizationThinkPattern.ReplaceAllString(value, "")
	return promptOptimizationOpenThinkPattern.ReplaceAllString(text, "")
}

// stripPromptOptimizationCodeFence also strips an unterminated opening fence to
// stay consistent with the frontend streaming cleaner.
func stripPromptOptimizationCodeFence(value string) string {
	text := strings.TrimSpace(value)
	if !strings.HasPrefix(text, "```") {
		return text
	}
	if !strings.Contains(text, "\n") {
		return ""
	}
	text = promptOptimizationOpenFencePattern.ReplaceAllString(text, "")
	text = strings.TrimSuffix(text, "\n```")
	return strings.TrimSpace(text)
}

func stripPromptOptimizationLabel(value string) string {
	text := strings.TrimSpace(value)
	for {
		next := strings.TrimSpace(promptOptimizationLabelPattern.ReplaceAllString(text, ""))
		if next == text {
			return text
		}
		text = next
	}
}

func promptOptimizationParams(params map[string]any) map[string]any {
	return withSystemInstruction(params, promptOptimizationSystemInstruction())
}

func promptOptimizationParamsForMedia(params map[string]any, payload generationMessageRequest) map[string]any {
	next := promptOptimizationParams(params)
	kind := strings.ToLower(strings.TrimSpace(payload.Kind))
	if isVideoGenerationRequest(payload) || (kind == "" && isStoryboardGenerationRequest(payload)) {
		next["system_instruction"] = videoPromptOptimizationSystemInstruction()
	}
	return next
}

// isStoryboardGenerationRequest reports whether the request targets a
// storyboard document section, independent of the requested media kind.
func isStoryboardGenerationRequest(payload generationMessageRequest) bool {
	return GenerationResourceTypeForRequest(payload) == "storyboard" || docs.HasStoryboardSegment(payload.Prompt)
}

// isVideoGenerationRequest reports whether the payload generates a video, which
// decides between the video-only optimizer prompt and the shared one.
func isVideoGenerationRequest(payload generationMessageRequest) bool {
	return strings.EqualFold(strings.TrimSpace(payload.Kind), string(coregeneration.KindVideo))
}

// promptOptimizationSystemInstruction returns the applied optimizer prompt,
// which the “系统助手提示词” page can edit and roll back by version.
func promptOptimizationSystemInstruction() string {
	return prompttemplates.ResolveContent(
		context.Background(),
		promptOptimizationTemplateID,
		promptOptimizationSystemInstructionText,
	)
}

// videoPromptOptimizationSystemInstruction returns the applied video-only
// optimizer prompt; it falls back to the built-in default until the user edits
// it on the same page.
func videoPromptOptimizationSystemInstruction() string {
	return prompttemplates.ResolveContent(
		context.Background(),
		videoPromptOptimizationTemplateID,
		videoPromptOptimizationSystemInstructionText,
	)
}
