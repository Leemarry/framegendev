package handlers

import (
	"log/slog"
	"net/http"

	"github.com/gin-gonic/gin"
	httpresponse "github.com/mediago-dev/mediago-drama/services/server/internal/http/response"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/attention"
)

// AttentionStore supplies the cross-project pending-decision feed.
type AttentionStore interface {
	List() ([]attention.Item, error)
}

// AgentAttention handles the global pending-decision feed.
type AgentAttention struct {
	store AttentionStore
}

// NewAgentAttention returns the attention feed route handler.
func NewAgentAttention(store AttentionStore) AgentAttention {
	return AgentAttention{store: store}
}

// HandleListAgentAttention godoc
// @Summary 获取待确认汇总
// @Description 返回所有项目中等待用户处理的确认项（生成参数确认、工具权限请求、文档改动审批）。
// @Description 这是唯一跨项目的待确认入口：项目内的 /agent/selections 等接口看不到别的项目。
// @Tags Agent
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/agent/attention [get]
func (handler AgentAttention) HandleListAgentAttention(context *gin.Context) {
	items, err := handler.store.List()
	if err != nil {
		httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
		return
	}
	slog.Debug("agent attention listed", "pending_count", len(items))
	httpresponse.OK(context, items)
}
