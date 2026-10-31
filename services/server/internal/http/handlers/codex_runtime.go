package handlers

import (
	"errors"
	"github.com/gin-gonic/gin"
	response "github.com/mediago-dev/mediago-drama/services/server/internal/http/response"
	settings "github.com/mediago-dev/mediago-drama/services/server/internal/service/settings"
	"net/http"
)

// HandleCodexRuntime godoc
// @Summary 读取本机 Codex 运行来源与自检
// @Tags Settings
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Router /api/v1/settings/codex-runtime [get]
func (h Settings) HandleCodexRuntime(c *gin.Context) {
	response.OK(c, h.service.InspectCodexRuntime(c.Request.Context()))
}

// HandlePutCodexRuntime godoc
// @Summary 保存 Codex 运行来源（不修改本机配置或已有渠道）
// @Tags Settings
// @Accept json
// @Produce json
// @Param payload body settings.CodexRuntimeSettings true "Runtime selection"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/settings/codex-runtime [put]
func (h Settings) HandlePutCodexRuntime(c *gin.Context) {
	value, err := decodeJSON[settings.CodexRuntimeSettings](c)
	if err != nil {
		response.ErrorFromStatus(c, http.StatusBadRequest, err)
		return
	}
	saved, err := h.service.SaveCodexRuntimeSettings(value)
	if err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, settings.ErrInvalidCodexRuntime) {
			status = http.StatusBadRequest
		}
		response.ErrorFromStatus(c, status, err)
		return
	}
	response.OK(c, saved)
}
