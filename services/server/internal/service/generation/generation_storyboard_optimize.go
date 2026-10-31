package generation

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	docs "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/documents"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
)

const (
	promptOptimizationOriginPanel               = "panel"
	promptOptimizationOriginOptimizeAndGenerate = "optimize_and_generate"
	promptOptimizationOriginBatch               = "batch"

	promptOptimizationSaveTimeout = 5 * time.Second
)

// buildPromptOptimizationMeta gathers the source identity and, for storyboard
// videos, a read-only view of the previous shot.
func (workflow *GenerationService) buildPromptOptimizationMeta(
	ctx context.Context,
	payload *generationMessageRequest,
	optimization *GenerationPromptOptimizationRequest,
	source string,
	origin string,
) *GenerationPromptOptimizationMeta {
	if workflow == nil || payload == nil || optimization == nil {
		return nil
	}
	targetKind := strings.ToLower(strings.TrimSpace(optimization.TargetKind))
	if targetKind == "" && !strings.EqualFold(payload.Kind, "text") {
		targetKind = strings.ToLower(strings.TrimSpace(payload.Kind))
	}
	storyboard := targetKind == "video" && isStoryboardGenerationRequest(*payload)

	meta := &GenerationPromptOptimizationMeta{
		Storyboard:       storyboard,
		Source:           strings.TrimSpace(source),
		Original:         strings.TrimSpace(source),
		TargetKind:       targetKind,
		HistorySessionID: strings.TrimSpace(optimization.HistorySessionID),
		Origin:           strings.TrimSpace(origin),
		ReferenceID:      optimization.ReferenceID,
		ReferenceName:    optimization.ReferenceName,
		Model:            optimization.Model,
		RouteID:          optimization.RouteID,
	}

	projectID := GenerationProjectIDForRequest(payload.ProjectID, "")
	documentID := strings.TrimSpace(payload.DocumentID)
	sectionID := strings.TrimSpace(payload.SectionID)
	if context := payload.DocumentContext; context != nil {
		if projectID == "" {
			projectID = GenerationProjectIDForRequest(context.ProjectID, "")
		}
		if documentID == "" {
			documentID = strings.TrimSpace(context.DocumentID)
		}
		if sectionID == "" {
			sectionID = strings.TrimSpace(context.SectionID)
		}
	}
	if projectID != "" && payload.ProjectID == "" {
		payload.ProjectID = projectID
	}
	if documentID != "" && payload.DocumentID == "" {
		payload.DocumentID = documentID
	}
	if sectionID != "" && payload.SectionID == "" {
		payload.SectionID = sectionID
	}
	meta.ProjectID = projectID
	meta.DocumentID = documentID
	meta.SectionID = sectionID
	if !storyboard && (projectID == "" || documentID == "" || sectionID == "") {
		if meta.HistorySessionID == "" || targetKind == "" {
			return nil
		}
		meta.DocumentID = ""
		meta.SectionID = ""
		return meta
	}

	if workflow.documents == nil || projectID == "" || documentID == "" {
		return meta
	}
	document, err := workflow.documents.RequireWorkspaceDocument(projectID, documentID)
	if err != nil {
		meta.ContextError = fmt.Errorf("读取分镜文档失败：%w", err)
		return meta
	}
	sections := generationDocumentSections(document)
	currentIndex := -1
	current := generationDocumentSection{}
	for index, section := range sections {
		if sectionID != "" && section.BlockID == sectionID {
			currentIndex = index
			current = section
			break
		}
	}
	if currentIndex < 0 && sectionID == "" && len(sections) == 1 {
		currentIndex = 0
		current = sections[0]
	}
	if currentIndex < 0 {
		return meta
	}

	meta.SectionTitle = current.Title
	meta.SectionHeading = generationDocumentSectionHeadingLineText(current.Markdown)
	original := strings.TrimSpace(current.Markdown)
	if original == "" {
		original = strings.TrimSpace(source)
	}
	meta.Original = withStoryboardHeading(original, meta.SectionHeading)

	if !storyboard || !storyboardPreviousShotEnabled(optimization) {
		return meta
	}
	continuity := ""
	if value, ok := docs.StoryboardFieldValue(current.Markdown, "衔接"); ok {
		continuity = value
	} else if value, ok := docs.StoryboardFieldValue(meta.Source, "衔接"); ok {
		continuity = value
	}
	if !storyboardContinuityAllowsPrevious(continuity) {
		return meta
	}

	previous := generationDocumentSection{}
	for index := currentIndex - 1; index >= 0; index-- {
		if docs.IsStoryboardSegmentTitle(sections[index].Title) {
			previous = sections[index]
			break
		}
	}
	if previous.BlockID == "" {
		return meta
	}

	previousOriginal := strings.TrimSpace(previous.Markdown)
	previousOptimized := ""
	if workflow.promptOptimizations != nil {
		saved, savedErr := workflow.promptOptimizations.LatestGenerationPromptOptimization(
			ctx, projectID, documentID, previous.BlockID,
		)
		switch {
		case savedErr == nil:
			if strings.TrimSpace(saved.OriginalMarkdown) != "" {
				previousOriginal = strings.TrimSpace(saved.OriginalMarkdown)
			}
			previousOptimized = strings.TrimSpace(saved.OptimizedMarkdown)
		case !errors.Is(savedErr, repository.ErrRecordNotFound):
			meta.ContextError = fmt.Errorf("读取上一镜优化结果失败：%w", savedErr)
			return meta
		}
	}
	previousContext := buildPreviousShotContext(previous.Title, previousOriginal, previousOptimized)
	if previousContext == "" {
		return meta
	}
	meta.PreviousSectionID = previous.BlockID
	meta.PreviousContext = previousContext
	return meta
}

// finalizeStoryboardOptimization cleans the optimizer output and stores the
// original/optimized pair for the next shot. It deliberately does not rewrite
// the segment or force an action-only merge: the video optimization assistant's
// own rules remain authoritative, and this step only adds bookkeeping.
func (workflow *GenerationService) finalizeStoryboardOptimization(
	ctx context.Context,
	meta *GenerationPromptOptimizationMeta,
	taskID string,
	raw string,
) (string, error) {
	if meta == nil || strings.TrimSpace(meta.Source) == "" {
		return raw, nil
	}
	optimized := strings.TrimSpace(cleanPromptOptimizationOutput(raw))
	if optimized == "" {
		return raw, nil
	}
	if meta.Storyboard {
		optimized = trimHeadingForBodySource(meta.Source, optimized)
	}
	if err := workflow.savePromptOptimizationSnapshot(ctx, meta, taskID, optimized); err != nil {
		return "", err
	}
	return optimized, nil
}

// trimHeadingForBodySource keeps the editor contract: the panel edits a section
// body without its H2 heading, while the history path edits the full segment.
// The assistant is allowed to return a full segment, so only the leading
// heading is removed when the input had no heading.
func trimHeadingForBodySource(source string, optimized string) string {
	if strings.HasPrefix(strings.TrimSpace(source), "#") {
		return optimized
	}
	lines := strings.Split(optimized, "\n")
	for index, line := range lines {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		if !strings.HasPrefix(trimmed, "#") {
			return optimized
		}
		return strings.TrimSpace(strings.Join(lines[index+1:], "\n"))
	}
	return optimized
}

// savePromptOptimizationSnapshot stores the before/after pair for the next shot.
func (workflow *GenerationService) savePromptOptimizationSnapshot(
	ctx context.Context,
	meta *GenerationPromptOptimizationMeta,
	taskID string,
	optimized string,
) error {
	if workflow.promptOptimizations == nil || meta == nil {
		return fmt.Errorf("无法保存分镜优化结果：存储不可用")
	}
	if strings.TrimSpace(taskID) == "" || strings.TrimSpace(meta.Original) == "" ||
		((strings.TrimSpace(meta.ProjectID) == "" || strings.TrimSpace(meta.DocumentID) == "" || strings.TrimSpace(meta.SectionID) == "") &&
			(strings.TrimSpace(meta.HistorySessionID) == "" || strings.TrimSpace(meta.TargetKind) == "")) {
		return fmt.Errorf("无法保存分镜优化结果：缺少项目、文档或镜头信息")
	}

	optimizedMarkdown := withStoryboardHeading(optimized, meta.SectionHeading)
	action, _ := docs.StoryboardFieldValue(optimizedMarkdown, "动作")
	saveCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), promptOptimizationSaveTimeout)
	defer cancel()
	snapshot := domain.GenerationPromptOptimizationModel{
		ID:                strings.TrimSpace(taskID),
		ProjectID:         meta.ProjectID,
		DocumentID:        meta.DocumentID,
		SectionID:         meta.SectionID,
		HistorySessionID:  meta.HistorySessionID,
		TargetKind:        meta.TargetKind,
		SectionTitle:      meta.SectionTitle,
		OriginalMarkdown:  withStoryboardHeading(meta.Original, meta.SectionHeading),
		SourcePrompt:      meta.Source,
		OptimizedMarkdown: optimizedMarkdown,
		OptimizedAction:   action,
		PreviousSectionID: meta.PreviousSectionID,
		Origin:            meta.Origin,
		Model:             meta.Model,
		RouteID:           meta.RouteID,
		ReferenceID:       meta.ReferenceID,
		ReferenceName:     meta.ReferenceName,
	}
	if err := workflow.promptOptimizations.CreateGenerationPromptOptimization(saveCtx, snapshot); err != nil {
		return fmt.Errorf("保存分镜优化结果失败：%w", err)
	}
	return nil
}

func storyboardPreviousShotEnabled(optimization *GenerationPromptOptimizationRequest) bool {
	if optimization == nil || optimization.ReferencePreviousShot == nil {
		return true
	}
	return *optimization.ReferencePreviousShot
}

// storyboardContinuityAllowsPrevious skips a previous shot when the current
// segment explicitly starts a new scene or jumps in time. Missing continuity is
// treated as continuous: older documents did not carry the field.
func storyboardContinuityAllowsPrevious(value string) bool {
	value = strings.TrimSpace(value)
	if value == "" {
		return true
	}
	return strings.HasPrefix(value, "连续") || strings.HasPrefix(value, "切镜")
}

func buildPreviousShotContext(title string, original string, optimized string) string {
	title = strings.TrimSpace(title)
	original = strings.TrimSpace(original)
	optimized = strings.TrimSpace(optimized)
	if original == "" {
		return ""
	}
	builder := strings.Builder{}
	builder.WriteString("【上一段剧情】\n")
	builder.WriteString("这是上一个镜头的历史内容。先读懂人物、道具、空间、光线和情绪如何延续，再结合当前镜头的新素材，优化生成当前镜头的提示词；历史内容只作衔接参考。\n")
	builder.WriteString("上一镜：" + title + "\n")
	builder.WriteString("【优化前原文】\n" + original + "\n")
	if optimized != "" {
		builder.WriteString("【已保存的优化后提示词（参考）】\n" + optimized + "\n")
	} else {
		builder.WriteString("【尚未保存优化结果，以上为文档原文】\n")
	}
	return strings.TrimSpace(builder.String())
}

// withStoryboardHeading keeps saved snapshots as complete H2 sections even when
// the editable prompt body (the panel path) does not include the heading.
func withStoryboardHeading(markdown string, heading string) string {
	markdown = strings.TrimSpace(markdown)
	heading = strings.TrimSpace(heading)
	if markdown == "" || heading == "" || strings.HasPrefix(markdown, "#") {
		return markdown
	}
	return heading + "\n\n" + markdown
}

func withSystemInstruction(params map[string]any, instruction string) map[string]any {
	next := make(map[string]any, len(params)+1)
	for key, value := range params {
		next[key] = value
	}
	if instruction = strings.TrimSpace(instruction); instruction != "" {
		next["system_instruction"] = instruction
	}
	return next
}
