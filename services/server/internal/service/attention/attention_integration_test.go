package attention_test

import (
	"path/filepath"
	"testing"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/attention"
	"github.com/mediago-dev/mediago-drama/services/server/internal/testutil"
)

// TestListAggregatesFromRealRepositories wires the service to the real workspace
// repositories on a throwaway database.
//
// The unit tests above prove the aggregation logic; this one proves the SQL side
// actually selects pending rows across projects (and ignores decided ones), which
// is the part that cannot be verified with stubs.
func TestListAggregatesFromRealRepositories(t *testing.T) {
	path := filepath.Join(t.TempDir(), "attention.sqlite")
	db, err := repository.OpenGormSQLite(path)
	if err != nil {
		t.Fatalf("opening sqlite: %v", err)
	}
	testutil.CloseDB(t, db)
	if err := repository.EnsureWorkspaceSchema(db); err != nil {
		t.Fatalf("ensuring schema: %v", err)
	}

	now := time.Date(2026, 10, 22, 4, 0, 0, 0, time.UTC)
	for _, project := range []domain.WorkspaceProjectModel{
		{ID: "project-a", Name: "雨夜木屋", Category: "drama", Status: "active", RelativeDir: "a", CreatedAt: now, UpdatedAt: now},
		{ID: "project-b", Name: "旧城故事", Category: "drama", Status: "active", RelativeDir: "b", CreatedAt: now, UpdatedAt: now},
	} {
		if err := db.Create(&project).Error; err != nil {
			t.Fatalf("seeding project %q: %v", project.ID, err)
		}
	}

	expiredAt := time.Now().UTC().Add(-time.Minute)
	for _, selection := range []domain.AgentSelectionModel{
		{
			ProjectID:  "project-a",
			ID:         "sel-pending",
			SessionID:  "session-a",
			Kind:       "generation_plan",
			Title:      "生成 2 张参考图",
			IntentJSON: `{"version":1,"items":[{"id":"a"},{"id":"b"}]}`,
			Status:     "pending",
			CreatedAt:  now,
		},
		{
			ProjectID: "project-a",
			ID:        "sel-decided",
			SessionID: "session-a",
			Kind:      "generation_plan",
			Title:     "已确认",
			Status:    "submitted",
			CreatedAt: now,
		},
		{
			// 真实的「生成参数」表单用的就是 form 这个 kind，曾经被白名单丢掉。
			ProjectID: "project-b",
			ID:        "sel-form-pending",
			SessionID: "session-b",
			Kind:      "form",
			Title:     "生成参数",
			Status:    "pending",
			CreatedAt: now,
		},
		{
			// 过期条目不该出现在待确认里：它已经不能确认了。
			ProjectID: "project-a",
			ID:        "sel-expired",
			SessionID: "session-a",
			Kind:      "form",
			Title:     "已超时的表单",
			Status:    "pending",
			CreatedAt: now.Add(-time.Hour),
			ExpiresAt: &expiredAt,
		},
	} {
		if err := db.Create(&selection).Error; err != nil {
			t.Fatalf("seeding selection %q: %v", selection.ID, err)
		}
	}

	approval := domain.DocumentToolApprovalModel{
		ProjectID: "project-b",
		ID:        "appr-pending",
		ToolName:  "write_document",
		Title:     "写入 角色册",
		Summary:   "新增 青璃",
		Status:    "pending",
		CreatedAt: now.Add(time.Minute),
	}
	if err := db.Create(&approval).Error; err != nil {
		t.Fatalf("seeding approval: %v", err)
	}

	// 会话状态：project-b 那一轮的运行已经被重启对账标成 paused，project-a 的还在跑。
	// 这是「重启后能看到确认但无法继续处理」的真实形状。
	for _, session := range []domain.AgentSessionModel{
		{SessionID: "session-b", ProjectID: "project-b", LastStatus: "paused", Lifecycle: "active"},
		{SessionID: "session-a", ProjectID: "project-a", LastStatus: "running", Lifecycle: "active"},
	} {
		if err := db.Create(&session).Error; err != nil {
			t.Fatalf("seeding session %q: %v", session.SessionID, err)
		}
	}

	repos, err := repository.OpenWorkspaceRepositories(path)
	if err != nil {
		t.Fatalf("opening repositories: %v", err)
	}
	service := attention.NewService(repos.Selections, repos.Approvals, repos.Workspace, nil, repos.AgentSessions)

	items, err := service.List()
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}

	if len(items) != 3 {
		t.Fatalf("List() returned %d items, want 3: %#v", len(items), items)
	}
	if items[0].Kind != attention.KindGenerationPlan || items[0].ProjectName != "雨夜木屋" {
		t.Fatalf("first item = %#v, want the pending generation plan of 雨夜木屋", items[0])
	}
	if items[0].ItemCount != 2 {
		t.Fatalf("itemCount = %d, want 2", items[0].ItemCount)
	}
	if items[1].Kind != attention.KindSelection || items[1].ProjectName != "旧城故事" {
		t.Fatalf("second item = %#v, want the pending form kept as a plain selection", items[1])
	}
	if items[2].Kind != attention.KindDocumentToolApproval || items[2].ProjectName != "旧城故事" {
		t.Fatalf("third item = %#v, want the pending approval of 旧城故事", items[2])
	}
	for _, item := range items {
		if item.ID == "selection:sel-expired" {
			t.Fatalf("expired selection leaked into the feed: %#v", items)
		}
	}

	// 会话状态要真的从库里读出来：project-b 的会话已被标 paused，所以那条确认
	// 必须带「已结束」，project-a 的还在跑，不能被误标。
	if !items[1].SessionEnded || items[1].SessionState != "paused" {
		t.Fatalf("second item = %#v, want the paused project-b session flagged as ended", items[1])
	}
	if items[0].SessionEnded {
		t.Fatalf("first item = %#v, want the running project-a session left actionable", items[0])
	}
}
