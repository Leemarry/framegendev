package mcp

import "testing"

func TestProgressIssuesMapIntoDocumentIssues(t *testing.T) {
	content := `# 制作进度｜测试

| 类别/条目 | 目标文档与章节 | 实际状态 | 缺项/下一动作 |
| --- | --- | --- | --- |
| 角色册 | 角色册｜测试剧.md | 待补 |  |
`
	issues := progressIssues(content, nil)
	if len(issues) != 1 {
		t.Fatalf("issues = %d, want 1 (%+v)", len(issues), issues)
	}
	if issues[0].Code != "progress.missing_next_action" {
		t.Fatalf("code = %q, want progress.missing_next_action", issues[0].Code)
	}
	if issues[0].Shot != "角色册" {
		t.Fatalf("shot = %q, want the row label 角色册", issues[0].Shot)
	}
}

func TestBuildCheckDocumentOutputFailsOnError(t *testing.T) {
	output := buildCheckDocumentOutput("doc-1", "progress", []checkIssue{
		{Severity: "warning", Code: "progress.note", Message: "note"},
		{Severity: "error", Code: "progress.missing_row", Message: "missing"},
	})
	if output.OK {
		t.Fatal("OK = true, want false when an error is present")
	}
	if output.ErrorCount != 1 || output.WarningCount != 1 {
		t.Fatalf("counts = %d/%d, want 1 error and 1 warning", output.ErrorCount, output.WarningCount)
	}
	if output.Category != "progress" || output.DocumentID != "doc-1" {
		t.Fatalf("output = %+v, want category progress and documentId doc-1", output)
	}
}
