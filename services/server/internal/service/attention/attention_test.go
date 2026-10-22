package attention_test

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/attention"
)

type stubSelections struct {
	models []domain.AgentSelectionModel
	err    error
}

func (stub stubSelections) ListPendingAgentSelectionsAllProjects() ([]domain.AgentSelectionModel, error) {
	return stub.models, stub.err
}

type stubApprovals struct {
	models []domain.DocumentToolApprovalModel
	err    error
}

func (stub stubApprovals) ListPendingDocumentToolApprovalsAllProjects() ([]domain.DocumentToolApprovalModel, error) {
	return stub.models, stub.err
}

type stubProjects struct {
	models []domain.WorkspaceProjectModel
	err    error
}

func (stub stubProjects) ListProjects() ([]domain.WorkspaceProjectModel, error) {
	return stub.models, stub.err
}

type stubPermissions struct {
	entries []attention.PendingPermission
}

func (stub stubPermissions) PendingPermissionsForAttention() []attention.PendingPermission {
	return stub.entries
}

type stubSessions struct {
	statuses map[string]string
	err      error
}

func (stub stubSessions) ListAgentSessionLastStatuses(sessionIDs []string) (map[string]string, error) {
	return stub.statuses, stub.err
}

var baseTime = time.Date(2026, 10, 22, 4, 0, 0, 0, time.UTC)

func TestListAggregatesEveryPendingSource(t *testing.T) {
	service := attention.NewService(
		stubSelections{models: []domain.AgentSelectionModel{{
			ProjectID:  "project-a",
			ID:         "selection-1",
			SessionID:  "session-1",
			Kind:       "generation_plan",
			Title:      "生成 2 张参考图",
			Prompt:     "确认后提交",
			IntentJSON: `{"version":1,"items":[{"id":"a"},{"id":"b"}]}`,
			Status:     "pending",
			CreatedAt:  baseTime,
		}}},
		stubApprovals{models: []domain.DocumentToolApprovalModel{{
			ProjectID: "project-b",
			ID:        "approval-1",
			ToolName:  "write_document",
			Title:     "写入 角色册",
			Summary:   "新增 青璃",
			Status:    "pending",
			CreatedAt: baseTime.Add(time.Minute),
		}}},
		stubProjects{models: []domain.WorkspaceProjectModel{
			{ID: "project-a", Name: "雨夜木屋"},
			{ID: "project-b", Name: "旧城故事"},
		}},
		stubPermissions{entries: []attention.PendingPermission{{
			ProjectID: "project-a",
			SessionID: "session-2",
			RequestID: "request-1",
			Title:     "允许执行命令",
			CreatedAt: baseTime.Add(2 * time.Minute).Format(time.RFC3339),
		}}},
		nil,
	)

	items, err := service.List()
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if len(items) != 3 {
		t.Fatalf("List() returned %d items, want 3: %#v", len(items), items)
	}

	if items[0].Kind != attention.KindGenerationPlan || items[0].ProjectName != "雨夜木屋" {
		t.Fatalf("first item = %#v, want the generation plan labelled with its project", items[0])
	}
	if items[0].ItemCount != 2 {
		t.Fatalf("generation plan itemCount = %d, want 2", items[0].ItemCount)
	}
	if items[1].Kind != attention.KindDocumentToolApproval || items[1].ProjectName != "旧城故事" {
		t.Fatalf("second item = %#v, want the document approval labelled with its project", items[1])
	}
	if items[2].Kind != attention.KindPermissionRequest || items[2].RequestID != "request-1" {
		t.Fatalf("third item = %#v, want the permission request", items[2])
	}
	if items[2].SessionID != "session-2" {
		t.Fatalf("permission item session = %q, want session-2", items[2].SessionID)
	}
}

// 旧的 kind 白名单把 `form`（真实的「生成参数」表单就用这个 kind）挡在外面，
// 导致用户在其他项目时看不到等待他的确认。这里钉住修正后的语义：任何 pending
// 选择都要出现，非 generation_plan 归到 KindSelection，只有空 id 才跳过。
func TestListIncludesEveryPendingSelectionKind(t *testing.T) {
	service := attention.NewService(
		stubSelections{models: []domain.AgentSelectionModel{
			{ProjectID: "project-a", ID: "selection-form", Kind: "form", Title: "生成参数", Status: "pending", CreatedAt: baseTime},
			{ProjectID: "project-a", ID: "selection-custom", Kind: "ask_user_selection", Status: "pending", CreatedAt: baseTime.Add(time.Minute)},
			{ProjectID: "project-a", ID: "", Kind: "generation_plan", Status: "pending", CreatedAt: baseTime},
		}},
		stubApprovals{},
		stubProjects{models: []domain.WorkspaceProjectModel{{ID: "project-a", Name: "A"}}},
		stubPermissions{},
		nil,
	)

	items, err := service.List()
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if len(items) != 2 {
		t.Fatalf("List() = %#v, want the two selections that have an id", items)
	}
	if items[0].Kind != attention.KindSelection || items[0].Title != "生成参数" {
		t.Fatalf("first item = %#v, want the form kept under the generic selection kind", items[0])
	}
	if items[1].Kind != attention.KindSelection {
		t.Fatalf("second item = %#v, want the domain-specific kind also kept", items[1])
	}
}

// 过期条目已经不能被确认，列出来只会让用户点进去发现提交不了。
func TestListSkipsExpiredSelections(t *testing.T) {
	// 用相对当前时间构造，否则固定时间戳迟早会变成「过去」而让这个测试失效。
	now := time.Now().UTC()
	expired := now.Add(-time.Minute)
	future := now.Add(time.Hour)
	service := attention.NewService(
		stubSelections{models: []domain.AgentSelectionModel{
			{ProjectID: "project-a", ID: "expired", Kind: "form", Status: "pending", CreatedAt: baseTime, ExpiresAt: &expired},
			{ProjectID: "project-a", ID: "alive", Kind: "form", Status: "pending", CreatedAt: baseTime, ExpiresAt: &future},
			{ProjectID: "project-a", ID: "no-expiry", Kind: "form", Status: "pending", CreatedAt: baseTime},
		}},
		stubApprovals{},
		stubProjects{models: []domain.WorkspaceProjectModel{{ID: "project-a", Name: "A"}}},
		stubPermissions{},
		nil,
	)

	items, err := service.List()
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if len(items) != 2 {
		t.Fatalf("List() = %#v, want only the unexpired selections", items)
	}
	for _, item := range items {
		if item.ID == "selection:expired" {
			t.Fatalf("expired selection leaked into the feed: %#v", items)
		}
	}
}

func TestListFallsBackToProjectIDWhenTheProjectRowIsGone(t *testing.T) {
	service := attention.NewService(
		stubSelections{models: []domain.AgentSelectionModel{{
			ProjectID: "project-missing",
			ID:        "selection-1",
			Kind:      "generation_plan",
			Status:    "pending",
			CreatedAt: baseTime,
		}}},
		stubApprovals{},
		stubProjects{models: []domain.WorkspaceProjectModel{{ID: "project-other", Name: "Other"}}},
		nil,
		nil,
	)

	items, err := service.List()
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if len(items) != 1 || items[0].ProjectName != "project-missing" {
		t.Fatalf("List() = %#v, want one item labelled with its raw project id", items)
	}
}

func TestListSkipsPermissionEntriesWithoutAProject(t *testing.T) {
	service := attention.NewService(
		stubSelections{},
		stubApprovals{},
		stubProjects{},
		stubPermissions{entries: []attention.PendingPermission{
			{ProjectID: " ", SessionID: "session-1", RequestID: "request-1"},
			{ProjectID: "project-a", SessionID: "session-1", RequestID: " "},
		}},
		nil,
	)

	items, err := service.List()
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if len(items) != 0 {
		t.Fatalf("List() = %#v, want no items", items)
	}
}

func TestListOrdersOldestFirst(t *testing.T) {
	service := attention.NewService(
		stubSelections{models: []domain.AgentSelectionModel{
			{ProjectID: "p", ID: "later", Kind: "generation_plan", Status: "pending", CreatedAt: baseTime.Add(time.Hour)},
			{ProjectID: "p", ID: "earlier", Kind: "generation_plan", Status: "pending", CreatedAt: baseTime},
		}},
		stubApprovals{},
		stubProjects{},
		nil,
		nil,
	)

	items, err := service.List()
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if len(items) != 2 || !strings.Contains(items[0].ID, "earlier") {
		t.Fatalf("List() = %#v, want the oldest item first", items)
	}
}

func TestListReportsSourceFailures(t *testing.T) {
	service := attention.NewService(
		stubSelections{err: errors.New("boom")},
		stubApprovals{},
		stubProjects{},
		nil,
		nil,
	)

	if _, err := service.List(); err == nil {
		t.Fatal("List() error = nil, want the failing source surfaced")
	}
}

// 会话状态查不出来时同样要报错：把「已经不能确认」当成「还能确认」展示，
// 正是这个待确认中心要避免的误导。
func TestListReportsSessionSourceFailures(t *testing.T) {
	service := attention.NewService(
		stubSelections{models: []domain.AgentSelectionModel{{
			ProjectID: "project-a",
			ID:        "selection-1",
			SessionID: "session-1",
			Kind:      "form",
			Status:    "pending",
			CreatedAt: baseTime,
		}}},
		stubApprovals{},
		stubProjects{},
		nil,
		stubSessions{err: errors.New("boom")},
	)

	if _, err := service.List(); err == nil {
		t.Fatal("List() error = nil, want the failing session source surfaced")
	}
}

func TestListToleratesMissingSources(t *testing.T) {
	items, err := attention.NewService(nil, nil, nil, nil, nil).List()
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if len(items) != 0 {
		t.Fatalf("List() = %#v, want no items", items)
	}
	if items == nil {
		t.Fatal("List() returned nil, want an empty slice so JSON encodes []")
	}
}

// 重启后落库的确认还在，但跑它的会话已经被启动对账标成 paused。把这件事标出来，
// 前端才能说「需要重新发起」，而不是把用户骗进一个死掉的对话。
func TestListMarksItemsWhoseSessionEnded(t *testing.T) {
	service := attention.NewService(
		stubSelections{models: []domain.AgentSelectionModel{
			{
				ProjectID: "project-a", ID: "selection-paused", SessionID: "session-paused",
				Kind: "form", Title: "生成参数", Status: "pending", CreatedAt: baseTime,
			},
			{
				ProjectID: "project-a", ID: "selection-live", SessionID: "session-live",
				Kind: "form", Title: "生成参数", Status: "pending", CreatedAt: baseTime.Add(time.Minute),
			},
		}},
		stubApprovals{},
		stubProjects{models: []domain.WorkspaceProjectModel{{ID: "project-a", Name: "A"}}},
		stubPermissions{entries: []attention.PendingPermission{{
			ProjectID: "project-a", SessionID: "session-paused", RequestID: "request-1",
			CreatedAt: baseTime.Add(2 * time.Minute).Format(time.RFC3339),
		}}},
		stubSessions{statuses: map[string]string{
			"session-paused": "paused",
			"session-live":   "running",
		}},
	)

	items, err := service.List()
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if len(items) != 3 {
		t.Fatalf("List() returned %d items, want 3: %#v", len(items), items)
	}

	if !items[0].SessionEnded || items[0].SessionState != "paused" {
		t.Fatalf("first item = %#v, want the paused session flagged as ended", items[0])
	}
	if items[1].SessionEnded {
		t.Fatalf("second item = %#v, want a running session left actionable", items[1])
	}
	// 权限请求只活在内存里，意味着那次运行还卡在等人，不该被标成已结束。
	if items[2].SessionEnded {
		t.Fatalf("permission item = %#v, want it never flagged as ended", items[2])
	}
}

func TestListSummarizesLongDetail(t *testing.T) {
	long := strings.Repeat("很长的提示词", 40)
	service := attention.NewService(
		stubSelections{models: []domain.AgentSelectionModel{{
			ProjectID: "p",
			ID:        "selection-1",
			Kind:      "generation_plan",
			Prompt:    long,
			Status:    "pending",
			CreatedAt: baseTime,
		}}},
		stubApprovals{},
		stubProjects{},
		nil,
		nil,
	)

	items, err := service.List()
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if len(items) != 1 {
		t.Fatalf("List() = %#v, want one item", items)
	}
	detail := items[0].Detail
	if !strings.HasSuffix(detail, "…") {
		t.Fatalf("detail = %q, want a truncation marker", detail)
	}
	if runes := []rune(strings.TrimSuffix(detail, "…")); len(runes) > 120 {
		t.Fatalf("detail kept %d runes, want at most 120", len(runes))
	}
}
