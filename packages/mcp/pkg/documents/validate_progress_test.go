package documents

import "testing"

func progressDoc(rows string) string {
	return `# 制作进度｜测试

## 完成情况

| 类别/条目 | 目标文档与章节 | 实际状态 | 缺项/下一动作 |
| --- | --- | --- | --- |
` + rows + `
`
}

func progressCodes(issues []ProgressIssue) map[string]int {
	counts := make(map[string]int, len(issues))
	for _, issue := range issues {
		counts[issue.Code]++
	}
	return counts
}

func TestValidateProgressDocumentAcceptsCompleteLedger(t *testing.T) {
	content := progressDoc(`| 立项书 | 立项书｜测试剧.md | 已核验完成 | - |
| 角色册 | 角色册｜测试剧.md | 已核验完成 | - |`)

	documents := []ProgressDocumentRef{
		{Title: "立项书｜测试剧", Category: "screenplay"},
		{Title: "角色册｜测试剧", Category: "character"},
	}
	issues := ValidateProgressDocument(content, ProgressValidateOptions{Documents: documents})
	if len(issues) != 0 {
		t.Fatalf("unexpected issues: %+v", issues)
	}
}

func TestValidateProgressDocumentRejectsStaleLedger(t *testing.T) {
	// The exact production failure: documents written, ledger still says 待补.
	content := progressDoc(`| 立项书 | 立项书｜测试剧.md | 待补 | 写全部小节 |`)
	documents := []ProgressDocumentRef{
		{Title: "立项书｜测试剧", Category: "screenplay"},
		{Title: "角色册｜测试剧", Category: "character"},
	}

	codes := progressCodes(ValidateProgressDocument(content, ProgressValidateOptions{Documents: documents}))
	if codes["progress.missing_row"] != 1 {
		t.Fatalf("missing_row = %d, want 1 (codes %v)", codes["progress.missing_row"], codes)
	}
}

func TestValidateProgressDocumentRequiresNextAction(t *testing.T) {
	content := progressDoc(`| 角色册 | 角色册｜测试剧.md | 待补 |  |`)

	codes := progressCodes(ValidateProgressDocument(content, ProgressValidateOptions{}))
	if codes["progress.missing_next_action"] != 1 {
		t.Fatalf("missing_next_action = %d, want 1 (codes %v)", codes["progress.missing_next_action"], codes)
	}
}

func TestValidateProgressDocumentRejectsUnknownStatus(t *testing.T) {
	content := progressDoc(`| 角色册 | 角色册｜测试剧.md | 差不多写完了 | - |`)

	codes := progressCodes(ValidateProgressDocument(content, ProgressValidateOptions{}))
	if codes["progress.bad_status"] != 1 {
		t.Fatalf("bad_status = %d, want 1 (codes %v)", codes["progress.bad_status"], codes)
	}
}

func TestValidateProgressDocumentRejectsUnknownDocument(t *testing.T) {
	content := progressDoc(`| 场景册 | 场景册｜不存在的剧.md | 已核验完成 | - |`)
	documents := []ProgressDocumentRef{{Title: "场景册｜测试剧", Category: "scene"}}

	codes := progressCodes(ValidateProgressDocument(content, ProgressValidateOptions{Documents: documents}))
	if codes["progress.unknown_document"] != 1 {
		t.Fatalf("unknown_document = %d, want 1 (codes %v)", codes["progress.unknown_document"], codes)
	}
	if codes["progress.missing_row"] != 1 {
		t.Fatalf("missing_row = %d, want 1 (codes %v)", codes["progress.missing_row"], codes)
	}
}

func TestValidateProgressDocumentRequiresTable(t *testing.T) {
	codes := progressCodes(ValidateProgressDocument("# 制作进度\n\n还没写。\n", ProgressValidateOptions{}))
	if codes["progress.no_table"] != 1 {
		t.Fatalf("no_table = %d, want 1 (codes %v)", codes["progress.no_table"], codes)
	}
}
