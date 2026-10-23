package handlers

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	httpresponse "github.com/mediago-dev/mediago-drama/services/server/internal/http/response"
	runtimeinstall "github.com/mediago-dev/mediago-drama/services/server/internal/service/runtimeinstall"
)

// RuntimeSettings handles runtime install configuration routes.
type RuntimeSettings struct {
	service *runtimeinstall.Service
}

// NewRuntimeSettings returns a runtime settings handler.
func NewRuntimeSettings(service *runtimeinstall.Service) RuntimeSettings {
	return RuntimeSettings{service: service}
}

// RuntimeSourceSectionUpdateRequest updates one download-source section.
type RuntimeSourceSectionUpdateRequest struct {
	ProfileID string                 `json:"profileId"`
	Values    map[string]interface{} `json:"values"`
}

// RuntimeSourceActiveProfileRequest switches the active download-source profile.
type RuntimeSourceActiveProfileRequest struct {
	ProfileID string `json:"profileId"`
}

// RuntimeSourceFallbackRequest toggles the official fallback.
type RuntimeSourceFallbackRequest struct {
	Enabled bool `json:"enabled"`
}

// RuntimeWorkspaceUpdateRequest stores a custom install location.
type RuntimeWorkspaceUpdateRequest struct {
	Path string `json:"path"`
}

// HandleGetRuntimeSourceSettings godoc
// @Summary 获取运行时下载源配置
// @Description 返回本地生成服务安装位置和下载来源配置。
// @Tags Settings
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/settings/runtime/source-settings [get]
func (handler RuntimeSettings) HandleGetRuntimeSourceSettings(context *gin.Context) {
	settings, err := handler.service.GetSourceSettings(context.Request.Context())
	if err != nil {
		writeRuntimeSettingsError(context, err)
		return
	}
	httpresponse.OK(context, settings)
}

// HandlePutRuntimeSourceSection godoc
// @Summary 保存运行时下载源区块
// @Description 保存指定区块在指定下载源下的地址配置。
// @Tags Settings
// @Accept json
// @Produce json
// @Param sectionId path string true "Section ID"
// @Param payload body RuntimeSourceSectionUpdateRequest true "Section values"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/settings/runtime/source-settings/{sectionId} [put]
func (handler RuntimeSettings) HandlePutRuntimeSourceSection(context *gin.Context) {
	var request RuntimeSourceSectionUpdateRequest
	if err := context.ShouldBindJSON(&request); err != nil {
		httpresponse.Fail(context, http.StatusBadRequest, "invalid request body", err)
		return
	}
	section, err := handler.service.SaveSourceSection(
		context.Request.Context(),
		context.Param("sectionId"),
		request.ProfileID,
		request.Values,
	)
	if err != nil {
		writeRuntimeSettingsError(context, err)
		return
	}
	httpresponse.OK(context, section)
}

// HandlePatchRuntimeActiveProfile godoc
// @Summary 切换运行时下载源
// @Description 切换国内镜像或官方源，后续安装生效。
// @Tags Settings
// @Accept json
// @Produce json
// @Param payload body RuntimeSourceActiveProfileRequest true "Active profile"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/settings/runtime/source-settings/active-profile [patch]
func (handler RuntimeSettings) HandlePatchRuntimeActiveProfile(context *gin.Context) {
	var request RuntimeSourceActiveProfileRequest
	if err := context.ShouldBindJSON(&request); err != nil {
		httpresponse.Fail(context, http.StatusBadRequest, "invalid request body", err)
		return
	}
	settings, err := handler.service.SetActiveProfile(context.Request.Context(), request.ProfileID)
	if err != nil {
		writeRuntimeSettingsError(context, err)
		return
	}
	httpresponse.OK(context, settings)
}

// HandlePatchRuntimeOfficialFallback godoc
// @Summary 设置运行时官方源备用
// @Description 切换镜像失败时是否回退到官方配置。
// @Tags Settings
// @Accept json
// @Produce json
// @Param payload body RuntimeSourceFallbackRequest true "Fallback setting"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/settings/runtime/source-settings/official-fallback [patch]
func (handler RuntimeSettings) HandlePatchRuntimeOfficialFallback(context *gin.Context) {
	var request RuntimeSourceFallbackRequest
	if err := context.ShouldBindJSON(&request); err != nil {
		httpresponse.Fail(context, http.StatusBadRequest, "invalid request body", err)
		return
	}
	settings, err := handler.service.SetOfficialFallback(context.Request.Context(), request.Enabled)
	if err != nil {
		writeRuntimeSettingsError(context, err)
		return
	}
	httpresponse.OK(context, settings)
}

// HandlePostRuntimeSourceReset godoc
// @Summary 恢复默认运行时下载配置
// @Description 恢复国内镜像、官方源和全部服务地址，已安装服务不受影响。
// @Tags Settings
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/settings/runtime/source-settings/reset [post]
func (handler RuntimeSettings) HandlePostRuntimeSourceReset(context *gin.Context) {
	settings, err := handler.service.ResetSourceSettings(context.Request.Context())
	if err != nil {
		writeRuntimeSettingsError(context, err)
		return
	}
	httpresponse.OK(context, settings)
}

// HandleGetRuntimeWorkspace godoc
// @Summary 获取运行时安装位置
// @Description 返回本地生成服务安装位置和是否允许修改。
// @Tags Settings
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/settings/runtime/workspace [get]
func (handler RuntimeSettings) HandleGetRuntimeWorkspace(context *gin.Context) {
	settings, err := handler.service.GetWorkspace(context.Request.Context())
	if err != nil {
		writeRuntimeSettingsError(context, err)
		return
	}
	httpresponse.OK(context, settings)
}

// HandlePutRuntimeWorkspace godoc
// @Summary 保存运行时安装位置
// @Description 保存自定义安装位置，目录不存在时创建并验证可写。
// @Tags Settings
// @Accept json
// @Produce json
// @Param payload body RuntimeWorkspaceUpdateRequest true "Workspace path"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 409 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/settings/runtime/workspace [put]
func (handler RuntimeSettings) HandlePutRuntimeWorkspace(context *gin.Context) {
	var request RuntimeWorkspaceUpdateRequest
	if err := context.ShouldBindJSON(&request); err != nil {
		httpresponse.Fail(context, http.StatusBadRequest, "invalid request body", err)
		return
	}
	settings, err := handler.service.SetWorkspace(context.Request.Context(), request.Path)
	if err != nil {
		writeRuntimeSettingsError(context, err)
		return
	}
	httpresponse.OK(context, settings)
}

// HandleDeleteRuntimeWorkspace godoc
// @Summary 恢复默认运行时安装位置
// @Description 清除自定义安装位置，后续安装使用默认位置。
// @Tags Settings
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Failure 409 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/settings/runtime/workspace [delete]
func (handler RuntimeSettings) HandleDeleteRuntimeWorkspace(context *gin.Context) {
	settings, err := handler.service.ResetWorkspace(context.Request.Context())
	if err != nil {
		writeRuntimeSettingsError(context, err)
		return
	}
	httpresponse.OK(context, settings)
}

func writeRuntimeSettingsError(context *gin.Context, err error) {
	switch {
	case errors.Is(err, runtimeinstall.ErrInvalidSourceSettings),
		errors.Is(err, runtimeinstall.ErrSectionNotFound),
		errors.Is(err, runtimeinstall.ErrProfileNotFound),
		errors.Is(err, runtimeinstall.ErrFieldInvalid),
		errors.Is(err, runtimeinstall.ErrWorkspacePathInvalid):
		httpresponse.Fail(context, http.StatusBadRequest, err.Error(), err)
	case errors.Is(err, runtimeinstall.ErrWorkspaceLocked):
		httpresponse.Fail(context, http.StatusConflict, err.Error(), err)
	default:
		httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
	}
}
