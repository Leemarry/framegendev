package handlers

import (
	stdcontext "context"
	"errors"
	"net"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	httpresponse "github.com/mediago-dev/mediago-drama/services/server/internal/http/response"
	serviceagent "github.com/mediago-dev/mediago-drama/services/server/internal/service/agent"
)

// agentBackendHealthTimeout bounds the self-check: it spawns the harness once
// to read its composed profile, which takes a couple of seconds at most.
const agentBackendHealthTimeout = 20 * time.Second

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

// HandleBackendHealth godoc
// @Summary Agent 后端自检
// @Description 检查本地 Agent 后端能否正常使用：启动器、profile 配置、凭据来源、可选模型。
// @Tags Agent
// @Produce json
// @Param id path string true "Backend id"
// @Success 200 {object} SwaggerEnvelope
// @Failure 503 {object} SwaggerEnvelope
// @Router /api/v1/agent/backends/{id}/health [get]
func (handler AgentBackends) HandleBackendHealth(context *gin.Context) {
	if handler.store == nil {
		httpresponse.Error(context, http.StatusServiceUnavailable, "agent backend service is unavailable")
		return
	}
	ctx, cancel := stdcontext.WithTimeout(context.Request.Context(), agentBackendHealthTimeout)
	defer cancel()
	httpresponse.OK(context, handler.store.Health(ctx, context.Param("id")))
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

// HandleBackendPath godoc
// @Summary 读取 Agent 程序路径设置
// @Tags Agent
// @Produce json
// @Param id path string true "Backend id"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Router /api/v1/agent/backends/{id}/path [get]
func (handler AgentBackends) HandleBackendPath(context *gin.Context) {
	if handler.store == nil {
		httpresponse.Error(context, http.StatusServiceUnavailable, "agent backend service is unavailable")
		return
	}
	path, err := handler.store.Path(context.Param("id"))
	if err != nil {
		httpresponse.ErrorFromStatus(context, http.StatusBadRequest, err)
		return
	}
	httpresponse.OK(context, path)
}

// HandleSaveBackendPath godoc
// @Summary 保存 Agent 程序路径（空值启用自动检测）
// @Tags Agent
// @Accept json
// @Produce json
// @Param id path string true "Backend id"
// @Param payload body serviceagent.BackendPath true "Program path"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Router /api/v1/agent/backends/{id}/path [put]
func (handler AgentBackends) HandleSaveBackendPath(context *gin.Context) {
	if handler.store == nil {
		httpresponse.Error(context, http.StatusServiceUnavailable, "agent backend service is unavailable")
		return
	}
	path, err := decodeJSON[serviceagent.BackendPath](context)
	if err == nil {
		err = handler.store.SavePath(context.Param("id"), path.Path)
	}
	if err != nil {
		httpresponse.ErrorFromStatus(context, http.StatusBadRequest, err)
		return
	}
	saved, err := handler.store.Path(context.Param("id"))
	if err != nil {
		httpresponse.ErrorFromStatus(context, http.StatusInternalServerError, err)
		return
	}
	httpresponse.OK(context, saved)
}

// HandleBrowseBackendDirectory godoc
// @Summary 在本机选择 Agent 安装目录
// @Tags Agent
// @Produce json
// @Param id path string true "Backend id"
// @Success 200 {object} SwaggerEnvelope
// @Failure 403 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Router /api/v1/agent/backends/{id}/browse-directory [post]
func (handler AgentBackends) HandleBrowseBackendDirectory(c *gin.Context) {
	host, _, err := net.SplitHostPort(c.Request.RemoteAddr)
	if err != nil || !net.ParseIP(host).IsLoopback() {
		httpresponse.Error(c, http.StatusForbidden, "只能从本机打开目录选择窗口")
		return
	}
	path, err := handler.store.BrowseDirectory(c.Request.Context(), c.Param("id"))
	if err != nil {
		httpresponse.ErrorFromStatus(c, http.StatusBadRequest, err)
		return
	}
	httpresponse.OK(c, path)
}
