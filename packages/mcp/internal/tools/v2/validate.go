package v2

import (
	"context"

	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
	mcpsdk "github.com/modelcontextprotocol/go-sdk/mcp"
)

func registerValidateTools(server *mcpsdk.Server, dispatcher Dispatcher, projectID string, closedWorld bool, logToolRegistered func(string)) {
	add[mediamcp.CheckDocumentInput](server, dispatcher, projectID, closedWorld, logToolRegistered, mediamcp.AgentDocumentTools.CheckDocument, func(ctx context.Context, dispatcher Dispatcher, projectID string, input mediamcp.CheckDocumentInput) (any, error) {
		return dispatcher.CheckDocument(ctx, projectID, input)
	})
}
