package handlers

import (
	"context"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/mediago-dev/mediago-drama/services/server/internal/http/dto"
	httpresponse "github.com/mediago-dev/mediago-drama/services/server/internal/http/response"
	service "github.com/mediago-dev/mediago-drama/services/server/internal/service/generation"
)

const (
	maxTextCompletionPromptBytes = 24 * 1024
	maxTextCompletionSystemBytes = 4 * 1024
)

// TextCompletionService supplies one non-persisted text completion.
type TextCompletionService interface {
	CompleteText(ctx context.Context, request service.TextCompletionRequest) (string, error)
}

// GenerationText exposes bounded internal text completion for workbench tools.
type GenerationText struct {
	service TextCompletionService
}

// NewGenerationText returns a generation text route handler.
func NewGenerationText(service TextCompletionService) GenerationText {
	return GenerationText{service: service}
}

// HandleCompleteText godoc
// @Summary 完成一次非持久化文本生成
// @Description 复用当前配置的文本模型，供剪辑工作台字幕翻译等客户端工具使用；不创建生成任务，不写入生成历史。
// @Tags Generation
// @Accept json
// @Produce json
// @Param payload body dto.TextCompletionRequest true "Text completion request"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 502 {object} SwaggerEnvelope
// @Router /api/v1/generation/text/complete [post]
func (handler GenerationText) HandleCompleteText(context *gin.Context) {
	payload, err := decodeJSON[dto.TextCompletionRequest](context)
	if err != nil {
		httpresponse.ErrorFromStatus(context, http.StatusBadRequest, err)
		return
	}
	prompt := strings.TrimSpace(payload.Prompt)
	systemInstruction := strings.TrimSpace(payload.SystemInstruction)
	if prompt == "" {
		httpresponse.Error(context, http.StatusBadRequest, "prompt 不能为空")
		return
	}
	if len(prompt) > maxTextCompletionPromptBytes {
		httpresponse.Error(context, http.StatusBadRequest, "prompt 过长")
		return
	}
	if len(systemInstruction) > maxTextCompletionSystemBytes {
		httpresponse.Error(context, http.StatusBadRequest, "systemInstruction 过长")
		return
	}
	text, err := handler.service.CompleteText(context.Request.Context(), service.TextCompletionRequest{
		Prompt:            prompt,
		SystemInstruction: systemInstruction,
		RouteID:           strings.TrimSpace(payload.RouteID),
		Model:             strings.TrimSpace(payload.Model),
	})
	if err != nil {
		httpresponse.Fail(
			context,
			http.StatusBadGateway,
			"文本模型调用失败，请先在设置中配置可用的文本模型后重试",
			err,
		)
		return
	}
	if strings.TrimSpace(text) == "" {
		httpresponse.Error(context, http.StatusBadGateway, "文本模型没有返回内容")
		return
	}
	httpresponse.OK(context, dto.TextCompletionResponse{Text: text})
}
