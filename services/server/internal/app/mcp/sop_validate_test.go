package mcp

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
)

func TestCheckSOPUsesProjectWorkDirectory(t *testing.T) {
	store := newWorkspaceStateService(t, t.TempDir())
	projectDir := requireMCPTestProject(t, store, "sop-project")
	dir := filepath.Join(projectDir, "work", "SOP", "test")
	if err := os.MkdirAll(dir, 0755); err != nil {
		t.Fatal(err)
	}
	adapter := NewAdapter(store, nil)
	adapter.document = &DocumentServer{store: store}
	result, err := adapter.CheckDocument(context.Background(), "sop-project", mediamcp.CheckDocumentInput{Category: "sop", SOPDir: "SOP/test"})
	if err != nil {
		t.Fatal(err)
	}
	if result.OK || result.ErrorCount != 3 {
		t.Fatalf("result = %+v", result)
	}
	files := map[string]string{
		"spec.md":      "| ID | 交付物 |\n| --- | --- |\n| T1 | 剧本 |\n",
		"tasks.md":     "| ID | 任务 | 状态 | 产物 |\n| --- | --- | --- | --- |\n| T1 | 剧本 | 待办 | - |\n",
		"checklist.md": "| ID | 验收项 | 状态 | 证据 |\n| --- | --- | --- | --- |\n| T1 | 核对 | 待验收 | - |\n",
	}
	for name, content := range files {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0644); err != nil {
			t.Fatal(err)
		}
	}
	documents, err := store.ListWorkspaceDocuments("sop-project")
	if err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	for _, document := range documents.Documents {
		seen[document.Title] = true
	}
	for _, title := range []string{"spec", "tasks", "checklist"} {
		if !seen[title] {
			t.Fatalf("missing %s in project documents: %+v", title, documents.Documents)
		}
	}
	result, err = adapter.CheckDocument(context.Background(), "sop-project", mediamcp.CheckDocumentInput{Category: "sop", SOPDir: "SOP/test"})
	if err != nil || result.OK || result.ErrorCount != 1 || result.Issues[0].Code != "sop.incomplete" {
		t.Fatalf("result = %+v, err = %v", result, err)
	}
	result, err = adapter.CheckDocument(context.Background(), "sop-project", mediamcp.CheckDocumentInput{Category: "sop", SOPDir: "../other"})
	if err != nil || result.OK || result.Issues[0].Code != "sop.invalid_path" {
		t.Fatalf("result = %+v, err = %v", result, err)
	}
}
