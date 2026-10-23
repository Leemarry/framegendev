package handlers

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/mediago-dev/mediago-drama/services/server/internal/http/dto"
	httpresponse "github.com/mediago-dev/mediago-drama/services/server/internal/http/response"
)

// GenerationPresetService supplies generation preset operations.
type GenerationPresetService interface {
	DeleteGenerationPreset(projectID, id string) error
	ListGenerationPresets(projectID, kind string) ([]dto.GenerationPresetRecord, error)
	SaveGenerationPreset(request dto.SaveGenerationPresetRequest) (dto.GenerationPresetRecord, error)
}

// GenerationPresets handles generation preset HTTP routes.
type GenerationPresets struct {
	service GenerationPresetService
}

// NewGenerationPresets returns a generation preset route handler.
func NewGenerationPresets(service GenerationPresetService) GenerationPresets {
	return GenerationPresets{service: service}
}

// HandleGenerationPresets godoc
// @Summary 获取生成预设
// @Description 返回指定项目与生成类型下的预设列表。
// @Tags Generation
// @Produce json
// @Param projectId path string true "Project ID"
// @Param kind query string false "Generation kind (image or video)"
// @Success 200 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/generation/projects/{projectId}/presets [get]
func (handler GenerationPresets) HandleGenerationPresets(context *gin.Context) {
	projectID, ok := requiredPathParam(context, "projectId", "projectId")
	if !ok {
		return
	}

	presets, err := handler.service.ListGenerationPresets(projectID, context.Query("kind"))
	if err != nil {
		httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
		return
	}

	httpresponse.OK(context, presets)
}

// HandlePutGenerationPreset godoc
// @Summary 保存生成预设
// @Description 按项目、生成类型与名称新增或覆盖一条生成预设。
// @Tags Generation
// @Accept json
// @Produce json
// @Param projectId path string true "Project ID"
// @Param payload body SwaggerObject true "Generation preset payload"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/generation/projects/{projectId}/presets [put]
func (handler GenerationPresets) HandlePutGenerationPreset(context *gin.Context) {
	projectID, ok := requiredPathParam(context, "projectId", "projectId")
	if !ok {
		return
	}
	payload, err := decodeJSON[dto.SaveGenerationPresetRequest](context)
	if err != nil {
		httpresponse.ErrorFromStatus(context, http.StatusBadRequest, err)
		return
	}
	payload.ProjectID = projectID

	preset, err := handler.service.SaveGenerationPreset(payload)
	if err != nil {
		httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
		return
	}

	httpresponse.OK(context, preset)
}

// HandleDeleteGenerationPreset godoc
// @Summary 删除生成预设
// @Description 删除指定项目下的一条生成预设。
// @Tags Generation
// @Produce json
// @Param projectId path string true "Project ID"
// @Param presetId path string true "Preset ID"
// @Success 200 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/generation/projects/{projectId}/presets/{presetId} [delete]
func (handler GenerationPresets) HandleDeleteGenerationPreset(context *gin.Context) {
	projectID, ok := requiredPathParam(context, "projectId", "projectId")
	if !ok {
		return
	}
	presetID, ok := requiredPathParam(context, "presetId", "presetId")
	if !ok {
		return
	}

	if err := handler.service.DeleteGenerationPreset(projectID, presetID); err != nil {
		httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
		return
	}

	httpresponse.OK(context, gin.H{"deleted": true})
}
