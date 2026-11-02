package handlers

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/services/server/internal/http/dto"
	httpresponse "github.com/mediago-dev/mediago-drama/services/server/internal/http/response"
	service "github.com/mediago-dev/mediago-drama/services/server/internal/service/generation"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/textcompletion"
)

const (
	maxTextCompletionPromptBytes = 24 * 1024
	maxTextCompletionSystemBytes = 64 * 1024
	// 一次文本补全最多带几张参考图。风格反推只需要一张，这里留一点余量，
	// 避免客户端把整批素材塞进一次补全请求。
	maxTextCompletionReferenceURLs = 4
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
		httpresponse.Error(context, http.StatusBadRequest, "系统助手提示词超过 64 KB，请缩短后重试")
		return
	}
	referenceURLs := make([]string, 0, len(payload.ReferenceURLs))
	for _, rawURL := range payload.ReferenceURLs {
		trimmed := strings.TrimSpace(rawURL)
		if trimmed == "" {
			continue
		}
		referenceURLs = append(referenceURLs, trimmed)
	}
	if len(referenceURLs) > maxTextCompletionReferenceURLs {
		httpresponse.Error(context, http.StatusBadRequest, "参考图数量超出上限")
		return
	}
	if !textcompletion.ValidExecutor(textcompletion.ExecutorType(payload.Executor)) {
		httpresponse.Error(context, http.StatusBadRequest, "未知的文本执行器")
		return
	}
	text, err := handler.service.CompleteText(context.Request.Context(), service.TextCompletionRequest{
		Prompt:            prompt,
		SystemInstruction: systemInstruction,
		RouteID:           strings.TrimSpace(payload.RouteID),
		Model:             strings.TrimSpace(payload.Model),
		Executor:          textcompletion.ExecutorType(payload.Executor),
		TryImageInput:     payload.TryImageInput,
		ReferenceURLs:     referenceURLs,
	})
	if err != nil {
		if errors.Is(err, textcompletion.ErrImageInputUnsupported) {
			httpresponse.Error(context, http.StatusBadRequest, "所选本地 Agent 的当前接入无法传递图片，请选择其他模型。")
			return
		}
		if errors.Is(err, service.ErrTextRouteCannotReadImages) {
			httpresponse.Error(
				context,
				http.StatusBadRequest,
				"当前文本模型不支持读图：这次请求带了参考图，请到设置里换一条支持视觉输入的文本路由（GPT / Gemini 系列）",
			)
			return
		}
		message := "文本模型调用失败，请先在设置中配置可用的文本模型后重试"
		if len(referenceURLs) > 0 {
			message = "反推失败，请检查所选模型是否支持图片、接入协议和参考图格式。"
			var upstream *coregeneration.HTTPError
			if errors.As(err, &upstream) && upstream.StatusCode > 0 {
				message = fmt.Sprintf("反推失败（上游 HTTP %d），请检查模型图片输入、接入协议和图片格式。", upstream.StatusCode)
			}
		}
		httpresponse.Fail(
			context,
			http.StatusBadGateway,
			message,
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
