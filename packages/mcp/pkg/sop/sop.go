// Package sop reconciles project task records without modifying user data.
package sop

import (
	"fmt"
	"io/fs"
	"os"
	"path"
	"strings"
)

// Issue describes an incomplete or inconsistent task record.
type Issue struct {
	Code    string
	Message string
}

// Validate checks three SOP documents and the files referenced by completed tasks.
// dir is relative to the project work directory.
func Validate(root *os.Root, dir string) []Issue {
	if !validPath(dir) || !strings.HasPrefix(dir, "SOP/") || strings.Count(dir, "/") != 1 {
		return []Issue{{"sop.invalid_path", "任务目录必须是 SOP/ 下的单层目录"}}
	}
	read := func(name string) (string, error) {
		data, err := root.ReadFile(path.Join(dir, name))
		return string(data), err
	}
	var issues []Issue
	contents := make(map[string]string)
	for _, name := range []string{"spec.md", "tasks.md", "checklist.md"} {
		content, err := read(name)
		if err != nil {
			issues = append(issues, Issue{"sop.missing_record", fmt.Sprintf("%s 读取失败: %v", name, err)})
			continue
		}
		contents[name] = content
	}
	if len(issues) != 0 {
		return issues
	}
	requirements := table(contents["spec.md"], []string{"ID", "交付物"})
	tasks := table(contents["tasks.md"], []string{"ID", "任务", "状态", "产物"})
	checks := table(contents["checklist.md"], []string{"ID", "验收项", "状态", "证据"})
	if len(requirements) == 0 || len(tasks) == 0 || len(checks) == 0 {
		return []Issue{{"sop.missing_table", "三份记录必须包含指定表头及至少一行数据"}}
	}
	required := map[string]bool{}
	for _, row := range requirements {
		id := row[0]
		if empty(id) || empty(row[1]) || required[id] {
			issues = append(issues, Issue{"sop.requirement", "交付物 ID 必须非空且唯一"})
			continue
		}
		required[id] = true
	}
	checkByID := map[string][][]string{}
	for _, row := range checks {
		checkByID[row[0]] = append(checkByID[row[0]], row)
	}
	seen := map[string]bool{}
	for _, row := range tasks {
		id, label, status, artifact := row[0], row[1], row[2], row[3]
		if !required[id] || seen[id] || empty(label) {
			issues = append(issues, Issue{"sop.task", fmt.Sprintf("任务 %s 无对应交付物、重复或缺少名称", id)})
			continue
		}
		seen[id] = true
		entries := checkByID[id]
		if len(entries) == 0 {
			issues = append(issues, Issue{"sop.missing_check", fmt.Sprintf("%s 缺少验收项", label)})
		}
		if status != "已完成" {
			if status != "待办" && status != "进行中" && status != "受阻" {
				issues = append(issues, Issue{"sop.bad_status", fmt.Sprintf("%s 状态无效: %s", label, status)})
			} else {
				issues = append(issues, Issue{"sop.incomplete", fmt.Sprintf("%s：%s", label, status)})
			}
		}
		if status == "已完成" {
			if !validPath(artifact) {
				issues = append(issues, Issue{"sop.missing_artifact", fmt.Sprintf("%s 未声明项目内产物文件", label)})
			} else if info, err := root.Stat(artifact); err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
				issues = append(issues, Issue{"sop.missing_artifact", fmt.Sprintf("%s 的产物不存在或为空：%s", label, artifact)})
			}
		}
		for _, check := range entries {
			if empty(check[1]) || (check[2] != "待验收" && check[2] != "通过" && check[2] != "受阻") {
				issues = append(issues, Issue{"sop.bad_check", fmt.Sprintf("%s 验收项或状态无效", label)})
				continue
			}
			if status == "已完成" && (check[2] != "通过" || empty(check[3])) {
				issues = append(issues, Issue{"sop.unverified", fmt.Sprintf("%s 的验收未通过或缺少证据：%s", label, check[1])})
			}
		}
	}
	for id := range required {
		if !seen[id] {
			issues = append(issues, Issue{"sop.missing_task", fmt.Sprintf("交付物 %s 缺少任务", id)})
		}
	}
	for id := range checkByID {
		if !required[id] {
			issues = append(issues, Issue{"sop.unknown_check", fmt.Sprintf("验收项 %s 没有对应交付物", id)})
		}
	}
	return issues
}

func validPath(p string) bool { return p != "." && fs.ValidPath(p) && !strings.Contains(p, `\`) }
func empty(s string) bool     { s = strings.TrimSpace(s); return s == "" || s == "-" || s == "无" }

// Tables are deliberately limited to plain cells: literal pipes are not part of the contract.
func table(content string, headers []string) [][]string {
	lines := strings.Split(strings.ReplaceAll(content, "\r\n", "\n"), "\n")
	var rows [][]string
	for i, line := range lines {
		cells := splitRow(line)
		if len(cells) != len(headers) {
			continue
		}
		match := true
		for j := range headers {
			if cells[j] != headers[j] {
				match = false
				break
			}
		}
		if !match || i+1 >= len(lines) {
			continue
		}
		separator := splitRow(lines[i+1])
		if len(separator) != len(headers) {
			continue
		}
		valid := true
		for _, cell := range separator {
			if len(strings.Trim(cell, "-: ")) != 0 || !strings.Contains(cell, "---") {
				valid = false
			}
		}
		if !valid {
			continue
		}
		for _, line := range lines[i+2:] {
			cells := splitRow(line)
			if len(cells) != len(headers) {
				if strings.HasPrefix(strings.TrimSpace(line), "|") {
					return nil
				}
				break
			}
			rows = append(rows, cells)
		}
		return rows
	}
	return nil
}

func splitRow(line string) []string {
	line = strings.TrimSpace(line)
	if !strings.HasPrefix(line, "|") || !strings.HasSuffix(line, "|") {
		return nil
	}
	parts := strings.Split(strings.Trim(line, "|"), "|")
	for i := range parts {
		parts[i] = strings.TrimSpace(parts[i])
	}
	return parts
}
