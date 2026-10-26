package handlers

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	httpresponse "github.com/mediago-dev/mediago-drama/services/server/internal/http/response"
	serviceupscale "github.com/mediago-dev/mediago-drama/services/server/internal/service/upscale"
)

// Upscale 暴露超分任务的提交、轮询与取消接口；模型与地址都在服务端配置里。
type Upscale struct {
	service *serviceupscale.Service
}

// NewUpscale 创建一个超分 HTTP handler。
func NewUpscale(service *serviceupscale.Service) Upscale {
	return Upscale{service: service}
}

// HandleUpscaleHealth godoc
// @Summary 探测超分微服务
// @Tags Upscale
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Router /api/v1/upscale/health [get]
func (handler Upscale) HandleUpscaleHealth(c *gin.Context) {
	httpresponse.OK(c, handler.service.Health(c.Request.Context()))
}

// UpscaleStartRequest 是超分提交接口的请求体；模型与地址不在请求里，避免客户端越权指定。
type UpscaleStartRequest struct {
	Scale int    `json:"scale" binding:"omitempty,oneof=2 4"`
	Dtype string `json:"dtype" binding:"omitempty,oneof=fp8 bf16"`
	// Mode 视频档位：fast = 逐帧（默认，快一个数量级），quality = FlashVSR（慢但时序更稳）。
	Mode string `json:"mode" binding:"omitempty,oneof=fast quality"`
}

// HandleStartUpscale godoc
// @Summary 提交一次超分任务
// @Tags Upscale
// @Accept json
// @Produce json
// @Param projectId path string true "Project ID"
// @Param assetId path string true "Asset ID"
// @Param request body handlers.UpscaleStartRequest true "scale (2|4), dtype (fp8|bf16), mode (fast|quality)"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Router /api/v1/projects/{projectId}/media-assets/{assetId}/upscale [post]
func (handler Upscale) HandleStartUpscale(c *gin.Context) {
	var request UpscaleStartRequest
	if err := c.ShouldBindJSON(&request); err != nil {
		httpresponse.Error(c, http.StatusBadRequest, "无效的超分参数")
		return
	}
	job, err := handler.service.Start(
		c.Request.Context(),
		c.Param("projectId"),
		c.Param("assetId"),
		serviceupscale.StartRequest{Scale: request.Scale, Dtype: request.Dtype, Mode: request.Mode},
	)
	if err != nil {
		respondUpscaleError(c, err)
		return
	}
	httpresponse.OK(c, job)
}

// HandleUpscaleJob godoc
// @Summary 查询超分任务并领取结果素材
// @Tags Upscale
// @Produce json
// @Param projectId path string true "Project ID"
// @Param jobId path string true "Upscale job ID"
// @Success 200 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Router /api/v1/projects/{projectId}/upscale-jobs/{jobId} [get]
func (handler Upscale) HandleUpscaleJob(c *gin.Context) {
	job, err := handler.service.Get(c.Request.Context(), c.Param("projectId"), c.Param("jobId"))
	if err != nil {
		respondUpscaleError(c, err)
		return
	}
	httpresponse.OK(c, job)
}

// HandleCancelUpscaleJob godoc
// @Summary 取消超分任务
// @Tags Upscale
// @Produce json
// @Param projectId path string true "Project ID"
// @Param jobId path string true "Upscale job ID"
// @Success 200 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Router /api/v1/projects/{projectId}/upscale-jobs/{jobId} [delete]
func (handler Upscale) HandleCancelUpscaleJob(c *gin.Context) {
	job, err := handler.service.Cancel(c.Request.Context(), c.Param("projectId"), c.Param("jobId"))
	if err != nil {
		respondUpscaleError(c, err)
		return
	}
	httpresponse.OK(c, job)
}

// respondUpscaleError 把服务层错误映射成稳定的 HTTP 状态，避免把上游故障说成参数错误。
func respondUpscaleError(c *gin.Context, err error) {
	var invalid serviceupscale.InvalidRequestError
	switch {
	case errors.As(err, &invalid):
		httpresponse.Error(c, http.StatusBadRequest, invalid.Message)
	case errors.Is(err, serviceupscale.ErrAssetNotFound), errors.Is(err, serviceupscale.ErrJobNotFound):
		httpresponse.Error(c, http.StatusNotFound, err.Error())
	case errors.Is(err, serviceupscale.ErrDisabled):
		httpresponse.Error(c, http.StatusConflict, err.Error())
	default:
		httpresponse.Fail(c, http.StatusBadGateway, "超分服务请求失败", err)
	}
}
