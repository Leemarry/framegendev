package mcp

import (
	"context"
	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
	"strings"
	"testing"
)

func TestLoadMentionSkillRefreshesAfterCatalogCreation(t *testing.T) {
	store := newWorkspaceStateService(t, t.TempDir())
	project := "live-mentions"
	requireMCPTestProject(t, store, project)
	adapter := NewAdapter(store, nil)
	ctx := context.Background()
	before, err := adapter.LoadSkill(ctx, project, mediamcp.LoadSkillInput{Name: "auto-mention-resolver"})
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(before.Content, "mention://characters/section_school") {
		t.Fatal("test started with unexpected resource")
	}
	_, _, err = store.StateService().Documents.CreateWorkspaceDocument(project, createWorkspaceDocumentRequest{ID: "characters", Title: "角色", Category: "character", Content: "<!-- section-id: section_school -->\n## 林晓（高中）\n只有文本\n<!-- section-id: section_adult -->\n## 林晓（成年）\n同一身份"})
	if err != nil {
		t.Fatal(err)
	}
	after, err := adapter.LoadSkill(ctx, project, mediamcp.LoadSkillInput{Name: "auto-mention-resolver"})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(after.Content, "mention://characters/section_school") || !strings.Contains(after.Content, "mention://characters/section_adult") {
		t.Fatal("new text-only resources absent from live index")
	}
}
