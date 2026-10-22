// Package attention aggregates every decision that is waiting for a human,
// across all projects.
//
// Agent confirmations used to be visible only inside the project and session
// that created them, so a user working in another project never learned that an
// agent had stopped and was waiting for them. This service is the single place
// that answers "what needs my click right now", and it is the only place: the
// frontend renders its output instead of re-deriving it from three different
// per-project endpoints.
package attention

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
)

// Kind identifies one class of pending human decision.
type Kind string

const (
	// KindGenerationPlan is the paid gate: image/video generation parameters
	// that a human must confirm before any credits are spent.
	KindGenerationPlan Kind = "generation_plan"
	// KindSelection is any other pending agent form asking the user to fill or
	// pick something.
	//
	// It is a single bucket on purpose. Selection kinds are an open set (`form`
	// plus domain-specific values), so enumerating them would silently drop
	// every kind nobody remembered to add — which is exactly how a pending
	// 「生成参数」form stayed invisible while the user worked in another project.
	KindSelection Kind = "selection"
	// KindPermissionRequest is an in-flight ACP tool permission request.
	KindPermissionRequest Kind = "permission_request"
	// KindDocumentToolApproval is a pending document write approval.
	KindDocumentToolApproval Kind = "document_tool_approval"
)

// selectionKind maps a stored selection kind to the feed bucket.
//
// Only the generation plan needs its own bucket, because it is the one kind the
// UI must warn about differently (confirming it spends credits). Everything else
// waits for the same thing: a human filling the form in its own session.
func selectionKind(storedKind string) Kind {
	if strings.TrimSpace(storedKind) == "generation_plan" {
		return KindGenerationPlan
	}
	return KindSelection
}

// Item is one pending decision, flattened for the global attention feed.
type Item struct {
	ID          string `json:"id"`
	Kind        Kind   `json:"kind"`
	ProjectID   string `json:"projectId"`
	ProjectName string `json:"projectName"`
	Title       string `json:"title"`
	Detail      string `json:"detail,omitempty"`
	SessionID   string `json:"sessionId,omitempty"`
	RequestID   string `json:"requestId,omitempty"`
	ItemCount   int    `json:"itemCount"`
	CreatedAt   string `json:"createdAt"`
	// SessionState is the raw persisted run status of the session that owns this
	// decision, so the UI can explain why an item cannot be acted on any more.
	SessionState string `json:"sessionState,omitempty"`
	// SessionEnded means the owning run is already over (app restart, failure,
	// cancel). The row still exists, but confirming it achieves nothing — the
	// session that would have acted on the answer is gone. Showing that is the
	// difference between "you have work waiting" and "this cannot be resumed".
	SessionEnded bool `json:"sessionEnded,omitempty"`
}

// PendingPermission is the minimal view of one in-memory permission request.
//
// Permission requests only exist while a run is blocked, so they are never
// persisted; the ACP runtime hands them over in this shape rather than exposing
// its whole request model.
type PendingPermission struct {
	ProjectID string
	SessionID string
	RequestID string
	Title     string
	CreatedAt string
}

// SelectionSource lists pending selections across every project.
type SelectionSource interface {
	ListPendingAgentSelectionsAllProjects() ([]domain.AgentSelectionModel, error)
}

// ApprovalSource lists pending document tool approvals across every project.
type ApprovalSource interface {
	ListPendingDocumentToolApprovalsAllProjects() ([]domain.DocumentToolApprovalModel, error)
}

// SessionSource reports the persisted run status of agent sessions so the feed
// can tell "still waiting for you" apart from "the run is already over".
type SessionSource interface {
	ListAgentSessionLastStatuses(sessionIDs []string) (map[string]string, error)
}

// ProjectSource supplies project names so the feed can say which project needs
// attention instead of showing a raw id.
type ProjectSource interface {
	ListProjects() ([]domain.WorkspaceProjectModel, error)
}

// PermissionSource lists in-memory permission requests across every session.
type PermissionSource interface {
	PendingPermissionsForAttention() []PendingPermission
}

// Service builds the cross-project attention feed.
type Service struct {
	selections  SelectionSource
	approvals   ApprovalSource
	projects    ProjectSource
	permissions PermissionSource
	sessions    SessionSource
}

// NewService creates the attention service. A nil permissions source simply
// contributes no permission items, which keeps the service usable in tests and
// in compositions that have no ACP runtime. A nil session source leaves the
// "run already over" flag unset, which degrades to the old behaviour instead of
// failing the whole feed.
func NewService(
	selections SelectionSource,
	approvals ApprovalSource,
	projects ProjectSource,
	permissions PermissionSource,
	sessions SessionSource,
) *Service {
	return &Service{
		selections:  selections,
		approvals:   approvals,
		projects:    projects,
		permissions: permissions,
		sessions:    sessions,
	}
}

// List returns every pending decision, oldest first.
//
// Any source failure is returned instead of being dropped: silently hiding a
// pending confirmation is the failure mode this feed exists to prevent, so a
// partial answer would be worse than an error the caller can surface.
func (service *Service) List() ([]Item, error) {
	items := []Item{}

	selectionItems, err := service.selectionItems()
	if err != nil {
		return nil, err
	}
	items = append(items, selectionItems...)

	approvalItems, err := service.approvalItems()
	if err != nil {
		return nil, err
	}
	items = append(items, approvalItems...)

	items = append(items, service.permissionItems()...)

	if err := service.annotateSessionState(items); err != nil {
		return nil, err
	}

	names, err := service.projectNames()
	if err != nil {
		return nil, err
	}
	for index := range items {
		if name := names[items[index].ProjectID]; name != "" {
			items[index].ProjectName = name
		} else {
			// A project row can be missing (deleted, or a test fixture). Showing
			// the id keeps the item actionable instead of blanking the label.
			items[index].ProjectName = items[index].ProjectID
		}
	}

	sort.SliceStable(items, func(first int, second int) bool {
		if items[first].CreatedAt != items[second].CreatedAt {
			return items[first].CreatedAt < items[second].CreatedAt
		}
		return items[first].ID < items[second].ID
	})
	return items, nil
}

func (service *Service) selectionItems() ([]Item, error) {
	if service.selections == nil {
		return nil, nil
	}
	models, err := service.selections.ListPendingAgentSelectionsAllProjects()
	if err != nil {
		return nil, fmt.Errorf("listing pending selections for attention: %w", err)
	}
	items := make([]Item, 0, len(models))
	now := time.Now().UTC()
	for _, model := range models {
		id := strings.TrimSpace(model.ID)
		if id == "" {
			continue
		}
		// 过期条目已经不等人了：列出来只会让用户点进去发现提交不了。
		// 用与 selection 服务清扫时相同的判定，避免两处对「过期」理解不一致。
		if model.ExpiresAt != nil && !model.ExpiresAt.After(now) {
			continue
		}
		kind := selectionKind(model.Kind)
		items = append(items, Item{
			ID:        string(kind) + ":" + id,
			Kind:      kind,
			ProjectID: strings.TrimSpace(model.ProjectID),
			Title:     firstNonEmpty(strings.TrimSpace(model.Title), defaultSelectionTitle(kind)),
			Detail:    summarize(model.Prompt),
			SessionID: strings.TrimSpace(model.SessionID),
			ItemCount: intentItemCount(model.IntentJSON),
			CreatedAt: formatTime(model.CreatedAt),
		})
	}
	return items, nil
}

func defaultSelectionTitle(kind Kind) string {
	if kind == KindGenerationPlan {
		return "生成参数确认"
	}
	return "等待你填写表单"
}

// annotateSessionState marks items whose owning run is already over.
//
// Persisted confirmations outlive the process that created them: after a restart
// the row is still pending, so the feed keeps listing it, but the session that
// would have acted on the answer has been paused by startup reconciliation. A
// user who clicks "去处理" then lands in a dead conversation. Flagging it here is
// what lets the UI say "需要重新发起" instead of pretending it still works.
//
// Permission requests are deliberately skipped: they only exist while a run is
// blocked, so a live one is by definition still actionable, and it has no
// persisted session status to consult.
func (service *Service) annotateSessionState(items []Item) error {
	if service.sessions == nil {
		return nil
	}
	sessionIDs := make([]string, 0, len(items))
	for _, item := range items {
		if item.Kind == KindPermissionRequest || item.SessionID == "" {
			continue
		}
		sessionIDs = append(sessionIDs, item.SessionID)
	}
	if len(sessionIDs) == 0 {
		return nil
	}

	statuses, err := service.sessions.ListAgentSessionLastStatuses(sessionIDs)
	if err != nil {
		return fmt.Errorf("listing session states for attention: %w", err)
	}
	for index := range items {
		if items[index].Kind == KindPermissionRequest {
			continue
		}
		// A missing session row means the conversation was deleted outright;
		// there is nothing left to resume either, so treat it as ended.
		status, found := statuses[items[index].SessionID]
		if !found {
			continue
		}
		items[index].SessionState = status
		items[index].SessionEnded = domain.AgentRunStatusIsTerminal(status)
	}
	return nil
}

func (service *Service) approvalItems() ([]Item, error) {
	if service.approvals == nil {
		return nil, nil
	}
	models, err := service.approvals.ListPendingDocumentToolApprovalsAllProjects()
	if err != nil {
		return nil, fmt.Errorf("listing pending document approvals for attention: %w", err)
	}
	items := make([]Item, 0, len(models))
	for _, model := range models {
		id := strings.TrimSpace(model.ID)
		if id == "" {
			continue
		}
		items = append(items, Item{
			ID:        string(KindDocumentToolApproval) + ":" + id,
			Kind:      KindDocumentToolApproval,
			ProjectID: strings.TrimSpace(model.ProjectID),
			Title:     firstNonEmpty(strings.TrimSpace(model.Title), strings.TrimSpace(model.ToolName), "文档改动待审批"),
			Detail:    summarize(model.Summary),
			ItemCount: 1,
			CreatedAt: formatTime(model.CreatedAt),
		})
	}
	return items, nil
}

func (service *Service) permissionItems() []Item {
	if service.permissions == nil {
		return nil
	}
	entries := service.permissions.PendingPermissionsForAttention()
	items := make([]Item, 0, len(entries))
	for _, entry := range entries {
		projectID := strings.TrimSpace(entry.ProjectID)
		requestID := strings.TrimSpace(entry.RequestID)
		if projectID == "" || requestID == "" {
			// Without a project the item cannot be acted on; skipping beats
			// showing an entry whose confirm button would fail.
			continue
		}
		items = append(items, Item{
			ID:        string(KindPermissionRequest) + ":" + requestID,
			Kind:      KindPermissionRequest,
			ProjectID: projectID,
			Title:     firstNonEmpty(strings.TrimSpace(entry.Title), "工具调用待授权"),
			SessionID: strings.TrimSpace(entry.SessionID),
			RequestID: requestID,
			ItemCount: 1,
			CreatedAt: entry.CreatedAt,
		})
	}
	return items
}

func (service *Service) projectNames() (map[string]string, error) {
	names := map[string]string{}
	if service.projects == nil {
		return names, nil
	}
	models, err := service.projects.ListProjects()
	if err != nil {
		return nil, fmt.Errorf("listing projects for attention labels: %w", err)
	}
	for _, model := range models {
		names[strings.TrimSpace(model.ID)] = strings.TrimSpace(model.Name)
	}
	return names, nil
}

// intentItemCount reports how many media items a generation plan covers, so the
// feed can say "2 项" instead of listing them.
func intentItemCount(intentJSON string) int {
	raw := strings.TrimSpace(intentJSON)
	if raw == "" {
		return 1
	}
	var intent struct {
		Items []json.RawMessage `json:"items"`
	}
	if err := json.Unmarshal([]byte(raw), &intent); err != nil {
		return 1
	}
	if len(intent.Items) == 0 {
		return 1
	}
	return len(intent.Items)
}

const detailLimit = 120

// summarize keeps a one-line hint short enough for a notification row.
func summarize(text string) string {
	trimmed := strings.Join(strings.Fields(strings.TrimSpace(text)), " ")
	if trimmed == "" {
		return ""
	}
	runes := []rune(trimmed)
	if len(runes) <= detailLimit {
		return trimmed
	}
	return string(runes[:detailLimit]) + "…"
}

func formatTime(value time.Time) string {
	if value.IsZero() {
		return ""
	}
	return domain.StringFromTime(value)
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}
