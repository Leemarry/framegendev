package handlers

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	httpresponse "github.com/mediago-dev/mediago-drama/services/server/internal/http/response"
	serviceagent "github.com/mediago-dev/mediago-drama/services/server/internal/service/agent"
)

// AgentBackends handles configured ACP backend routes.
type AgentBackends struct {
	store *serviceagent.AgentBackendService
}

// NewAgentBackends returns an agent backend route handler.
func NewAgentBackends(store *serviceagent.AgentBackendService) AgentBackends {
	return AgentBackends{store: store}
}

// AgentBackendSelection is the request body for switching the active backend.
type AgentBackendSelection struct {
	ID string `json:"id"`
}

// HandleListBackends godoc
// @Summary 获取 Agent 后端
// @Description 返回当前可用的 ACP 兼容 Agent 后端及激活状态。
// @Tags Agent
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/agent/backends [get]
func (handler AgentBackends) HandleListBackends(context *gin.Context) {
	httpresponse.OK(context, handler.store.ListBackends())
}

// HandleSelectBackend godoc
// @Summary 切换 Agent 后端
// @Description 切换当前生效的 ACP Agent 后端，并记住这次选择。
// @Tags Agent
// @Accept json
// @Produce json
// @Param payload body AgentBackendSelection true "Backend id"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Failure 503 {object} SwaggerEnvelope
// @Router /api/v1/agent/backends/active [post]
func (handler AgentBackends) HandleSelectBackend(context *gin.Context) {
	if handler.store == nil {
		httpresponse.Error(context, http.StatusServiceUnavailable, "agent backend service is unavailable")
		return
	}
	payload, err := decodeJSON[AgentBackendSelection](context)
	if err != nil {
		httpresponse.ErrorFromStatus(context, http.StatusBadRequest, err)
		return
	}
	if err := handler.store.SetActive(payload.ID); err != nil {
		if errors.Is(err, serviceagent.ErrUnknownAgentBackend) {
			httpresponse.ErrorFromStatus(context, http.StatusBadRequest, err)
			return
		}
		httpresponse.ErrorFromStatus(context, http.StatusInternalServerError, err)
		return
	}
	httpresponse.OK(context, handler.store.ListBackends())
}
