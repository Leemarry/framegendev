package handlers

import (
	"github.com/gin-gonic/gin"
	httpresponse "github.com/mediago-dev/mediago-drama/services/server/internal/http/response"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/media"
	"net/http"
)

// HandleProcessMediaAsset godoc
// @Summary 处理项目音视频素材并保存新素材
// @Tags Media Assets
// @Accept json
// @Produce json
// @Param projectId path string true "Project ID"
// @Param assetId path string true "Asset ID"
// @Param request body media.ProcessRequest true "speed (0.1-4), trim (start/end seconds), extractAudio or mute"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Router /api/v1/projects/{projectId}/media-assets/{assetId}/process [post]
func (handler MediaAssets) HandleProcessMediaAsset(c *gin.Context) {
	var request media.ProcessRequest
	if err := c.ShouldBindJSON(&request); err != nil {
		httpresponse.Error(c, http.StatusBadRequest, "无效的媒体处理参数")
		return
	}
	asset, err := handler.service.Process(c.Request.Context(), c.Param("projectId"), c.Param("assetId"), request)
	if err != nil {
		httpresponse.ErrorFromStatus(c, http.StatusBadRequest, err)
		return
	}
	httpresponse.OK(c, asset)
}
