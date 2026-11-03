package sop

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestValidateReconcilesDeliverables(t *testing.T) {
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "SOP", "test"), 0755); err != nil {
		t.Fatal(err)
	}
	write := func(name, content string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, filepath.FromSlash(name)), []byte(content), 0644); err != nil {
			t.Fatal(err)
		}
	}
	write("SOP/test/spec.md", "| ID | 交付物 |\n| --- | --- |\n| T1 | 剧本 |\n| T2 | 角色 |\n")
	write("SOP/test/tasks.md", "| ID | 任务 | 状态 | 产物 |\n| --- | --- | --- | --- |\n| T1 | 写剧本 | 已完成 | 剧本.md |\n| T2 | 写角色 | 待办 | - |\n")
	write("SOP/test/checklist.md", "| ID | 验收项 | 状态 | 证据 |\n| --- | --- | --- | --- |\n| T1 | 核对剧本 | 通过 | 已读剧本 |\n| T2 | 核对角色 | 待验收 | - |\n")
	write("剧本.md", "第一集")
	root, err := os.OpenRoot(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()
	assertCode := func(code string) {
		t.Helper()
		for _, issue := range Validate(root, "SOP/test") {
			if issue.Code == code {
				return
			}
		}
		t.Fatalf("missing %s: %+v", code, Validate(root, "SOP/test"))
	}
	assertCode("sop.incomplete")
	write("SOP/test/tasks.md", "| ID | 任务 | 状态 | 产物 |\n| --- | --- | --- | --- |\n| T1 | 写剧本 | 已完成 | 剧本.md |\n| T2 | 写角色 | 已完成 | 角色.md |\n")
	assertCode("sop.missing_artifact")
	assertCode("sop.unverified")
	write("角色.md", "角色设定")
	write("SOP/test/checklist.md", "| ID | 验收项 | 状态 | 证据 |\n| --- | --- | --- | --- |\n| T1 | 核对剧本 | 通过 | 已读剧本 |\n| T2 | 核对角色 | 通过 | 已读角色 |\n")
	if issues := Validate(root, "SOP/test"); len(issues) != 0 {
		t.Fatalf("unexpected issues: %+v", issues)
	}
	if issues := Validate(root, "../outside"); len(issues) != 1 || issues[0].Code != "sop.invalid_path" {
		t.Fatalf("invalid path: %+v", issues)
	}
	write("SOP/test/tasks.md", strings.ReplaceAll("| ID | 任务 | 状态 | 产物 |\n| --- | --- | --- | --- |\n| T1 | 写剧本 | 已完成 | 剧本.md |\n", "\r", ""))
	assertCode("sop.missing_task")
}
