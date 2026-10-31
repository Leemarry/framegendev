package handlers

import (
	"context"
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/mediago-dev/mediago-drama/services/server/internal/http/dto"
	httpresponse "github.com/mediago-dev/mediago-drama/services/server/internal/http/response"
	servicedirectorstage "github.com/mediago-dev/mediago-drama/services/server/internal/service/directorstage"
)

// DirectorStageService supplies AI scene-plan generation for the 3D stage.
type DirectorStageService interface {
	GeneratePlan(ctx context.Context, request dto.DirectorStagePlanRequest) (dto.DirectorStagePlanResponse, error)
}

// DirectorStage handles director-stage planning routes.
type DirectorStage struct {
	service DirectorStageService
}

// NewDirectorStage returns a director-stage route handler.
func NewDirectorStage(service DirectorStageService) DirectorStage {
	return DirectorStage{service: service}
}

// HandleGeneratePlan godoc
// @Summary 生成 3D 导演台场景计划
// @Description 根据当前分镜与补充描述，调用已配置的文本模型生成经过校验的场景计划。接口不修改节点数据，返回的计划由调用方应用到自己的导演台项目。
// @Tags Director Stage
// @Accept json
// @Produce json
// @Param projectId path string true "Project ID"
// @Param payload body dto.DirectorStagePlanRequest true "Storyboard and scene-plan request"
// @Success 200 {object} DirectorStagePlanEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 502 {object} SwaggerEnvelope
// @Failure 503 {object} SwaggerEnvelope
// @Failure 504 {object} SwaggerEnvelope
// @Router /api/v1/projects/{projectId}/director-stage/plan [post]
func (handler DirectorStage) HandleGeneratePlan(context *gin.Context) {
	if _, ok := requiredProjectID(context); !ok {
		return
	}
	payload, err := decodeJSON[dto.DirectorStagePlanRequest](context)
	if err != nil {
		httpresponse.ErrorFromStatus(context, http.StatusBadRequest, err)
		return
	}

	result, err := handler.service.GeneratePlan(context.Request.Context(), payload)
	if err != nil {
		writeDirectorStageError(context, err)
		return
	}
	httpresponse.OK(context, result)
}

func writeDirectorStageError(context *gin.Context, err error) {
	switch {
	case errors.Is(err, servicedirectorstage.ErrInvalidRequest):
		httpresponse.Error(context, http.StatusBadRequest, "请提供有效的分镜内容或场景描述")
	case errors.Is(err, servicedirectorstage.ErrModelUnavailable):
		httpresponse.Fail(
			context,
			http.StatusServiceUnavailable,
			"没有可用的文本模型：请先在设置中配置文本模型，或登录 Codex 后重试",
			err,
		)
	case errors.Is(err, servicedirectorstage.ErrModelTimeout):
		httpresponse.Fail(context, http.StatusGatewayTimeout, "场景规划超时，请稍后重试", err)
	case errors.Is(err, servicedirectorstage.ErrInvalidPlan):
		httpresponse.Fail(context, http.StatusBadGateway, "模型没有返回可用的场景计划，请重试", err)
	case errors.Is(err, servicedirectorstage.ErrModelFailed):
		httpresponse.Fail(context, http.StatusBadGateway, "场景规划模型调用失败，请检查模型配置后重试", err)
	default:
		httpresponse.Fail(context, http.StatusInternalServerError, "场景规划失败", err)
	}
}
