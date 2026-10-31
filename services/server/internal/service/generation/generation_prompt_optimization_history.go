package generation

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/http/dto"
)

// ListPromptOptimizationHistory returns saved optimizations for one document section.
func (workflow *GenerationService) ListPromptOptimizationHistory(ctx context.Context, projectID, documentID, sectionID, sessionID, kind string) (dto.GenerationPromptOptimizationHistoryResponse, error) {
	if workflow == nil || workflow.promptOptimizations == nil {
		return dto.GenerationPromptOptimizationHistoryResponse{}, fmt.Errorf("提示词优化历史不可用")
	}
	if kind != "image" && kind != "video" && kind != "audio" && kind != "text" {
		return dto.GenerationPromptOptimizationHistoryResponse{}, fmt.Errorf("无效的生成类型")
	}
	var models []domain.GenerationPromptOptimizationModel
	var err error
	if strings.TrimSpace(projectID) != "" && strings.TrimSpace(documentID) != "" && strings.TrimSpace(sectionID) != "" {
		models, err = workflow.promptOptimizations.ListGenerationPromptOptimizations(ctx, projectID, documentID, sectionID, kind)
	} else if strings.TrimSpace(sessionID) != "" {
		models, err = workflow.promptOptimizations.ListSessionPromptOptimizations(ctx, sessionID, kind)
	} else {
		return dto.GenerationPromptOptimizationHistoryResponse{}, fmt.Errorf("缺少项目、文档和对象，或生成会话信息")
	}
	if err != nil {
		return dto.GenerationPromptOptimizationHistoryResponse{}, fmt.Errorf("读取提示词优化历史：%w", err)
	}
	snapshots := make([]dto.GenerationPromptOptimizationSnapshot, 0, len(models))
	for _, model := range models {
		snapshots = append(snapshots, dto.GenerationPromptOptimizationSnapshot{
			ID: model.ID, SectionTitle: model.SectionTitle, OriginalMarkdown: model.OriginalMarkdown, SourcePrompt: model.SourcePrompt, OptimizedMarkdown: model.OptimizedMarkdown,
			Model: model.Model, ReferenceName: model.ReferenceName, CreatedAt: model.CreatedAt.Format(time.RFC3339Nano),
		})
	}
	return dto.GenerationPromptOptimizationHistoryResponse{Snapshots: snapshots}, nil
}
