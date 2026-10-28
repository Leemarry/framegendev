package mcp

import (
	"strings"

	appworkspace "github.com/mediago-dev/mediago-drama/services/server/internal/app/workspace"
	serviceskill "github.com/mediago-dev/mediago-drama/services/server/internal/service/skill"
)

// Adapter bridges CLI-owned workspace services into packages/mcp server
// dependency interfaces.
type Adapter struct {
	store         *appworkspace.WorkspaceStateService
	events        EventPublisher
	skillRegistry *serviceskill.Registry
	document      *DocumentServer
	external      *ExternalServer
	// automationBaseURL is the running server's origin, used by the automation
	// tools so a run drives the same public endpoints the workspace UI uses.
	automationBaseURL string
	automationRuns    *automationStore
}

// NewAdapter creates a MediaGo Drama MCP adapter.
func NewAdapter(store *appworkspace.WorkspaceStateService, events EventPublisher) *Adapter {
	return NewAdapterWithSkillRegistry(store, events, nil)
}

// NewAdapterWithSkillRegistry creates a MediaGo Drama MCP adapter with an
// explicit skill registry.
func NewAdapterWithSkillRegistry(
	store *appworkspace.WorkspaceStateService,
	events EventPublisher,
	skillRegistry *serviceskill.Registry,
) *Adapter {
	if skillRegistry == nil {
		skillRegistry = newSkillRegistryForWorkspace(store)
	}
	return &Adapter{
		store:          store,
		events:         events,
		skillRegistry:  skillRegistry,
		automationRuns: newAutomationStore(),
	}
}

// SetAutomationBaseURL sets the server origin the automation tools call back to.
// An empty value disables the automation tools with a clear error instead of
// silently running against the wrong host.
func (adapter *Adapter) SetAutomationBaseURL(baseURL string) {
	adapter.automationBaseURL = strings.TrimRight(strings.TrimSpace(baseURL), "/")
}

// NormalizeProjectID validates and normalizes a project ID for document tools.
func (adapter *Adapter) NormalizeProjectID(projectID string) (string, error) {
	return adapter.normalizeProjectID(projectID)
}
