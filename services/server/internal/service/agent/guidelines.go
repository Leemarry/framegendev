package agent

import (
	"context"

	"github.com/mediago-dev/mediago-drama/services/server/internal/service/prompttemplates"
)

const (
	// DefaultAgentName is the fixed display name for local workspace agent output.
	DefaultAgentName = "MediaGo Drama Agent"
)

// agentPersonaTemplateID is the editable template that owns the runtime identity
// sentence declared to the document MCP server.
const agentPersonaTemplateID = "AGENT_PERSONA"

// agentPersonaFallback keeps the identity usable before the template store is
// wired, so early MCP config assembly never runs without a persona.
const agentPersonaFallback = "你是 MediaGo Drama 内的本地工作区 Agent。帮助用户处理项目内的 Markdown 文档树。"

// DefaultAgentPersona returns the applied runtime identity sentence for local
// workspace agent runs.
func DefaultAgentPersona() string {
	return prompttemplates.ResolveContent(context.Background(), agentPersonaTemplateID, agentPersonaFallback)
}
