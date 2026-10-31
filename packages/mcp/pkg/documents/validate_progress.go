package documents

import (
	"fmt"
	"strings"
)

// ProgressDocumentRef is one project document that a production ledger must
// account for. Titles are the display titles stored on the document.
type ProgressDocumentRef struct {
	Title    string
	Category string
}

// ProgressValidateOptions carries the project documents used for reconciliation.
// When Documents is empty the ledger is only checked for internal consistency.
type ProgressValidateOptions struct {
	Documents []ProgressDocumentRef
}

// ProgressIssue is one problem reported by the progress ledger validator.
type ProgressIssue struct {
	Severity string
	Code     string
	Message  string
	Line     int
	Row      string
}

var progressStatuses = []string{"已核验完成", "待补", "无新增", "受阻"}

// progressTrackedCategories are the document kinds that must have a ledger row.
var progressTrackedCategories = map[string]string{
	"screenplay": "剧本",
	"character":  "角色册",
	"scene":      "场景册",
	"prop":       "道具册",
	"storyboard": "分镜",
}

// ValidateProgressDocument checks a production ledger (制作进度): the table shape,
// the status vocabulary, that every 待补 row names a next action, and that the
// ledger agrees with the documents actually stored in the project.
func ValidateProgressDocument(content string, opts ProgressValidateOptions) []ProgressIssue {
	lines := strings.Split(strings.ReplaceAll(content, "\r\n", "\n"), "\n")
	issues := make([]ProgressIssue, 0, 8)

	headerIndex, columns := findProgressTableHeader(lines)
	if headerIndex < 0 {
		return append(issues, ProgressIssue{
			Severity: "error",
			Code:     "progress.no_table",
			Message:  "缺制作进度表：必须有「类别/条目｜目标文档与章节｜实际状态｜缺项/下一动作」四列表格",
			Line:     0,
		})
	}

	type row struct {
		line   int
		status string
		next   string
		target string
		label  string
	}
	rows := make([]row, 0, 12)

	for i := headerIndex + 1; i < len(lines); i++ {
		trimmed := strings.TrimSpace(lines[i])
		if !strings.HasPrefix(trimmed, "|") {
			break
		}
		if isProgressSeparatorRow(trimmed) {
			continue
		}
		cells := splitProgressRow(trimmed)
		if len(cells) < len(columns.minimum) {
			issues = append(issues, ProgressIssue{
				Severity: "error",
				Code:     "progress.bad_row",
				Message:  fmt.Sprintf("这一行列数不足：需要 %d 列（类别、目标文档与章节、实际状态、缺项/下一动作）", len(columns.minimum)),
				Line:     i + 1,
			})
			continue
		}
		entry := row{
			line:   i + 1,
			label:  cellAt(cells, columns.label),
			target: cellAt(cells, columns.target),
			status: cellAt(cells, columns.status),
			next:   cellAt(cells, columns.next),
		}
		rows = append(rows, entry)

		if !isProgressStatus(entry.status) {
			issues = append(issues, ProgressIssue{
				Severity: "error",
				Code:     "progress.bad_status",
				Message:  fmt.Sprintf("实际状态「%s」不合法，只能写：%s", entry.status, strings.Join(progressStatuses, " / ")),
				Line:     entry.line,
				Row:      entry.label,
			})
			continue
		}
		if entry.status == "待补" && !hasNextAction(entry.next) {
			issues = append(issues, ProgressIssue{
				Severity: "error",
				Code:     "progress.missing_next_action",
				Message:  "状态为「待补」时必须写明下一具体动作，不能留空或写「无」",
				Line:     entry.line,
				Row:      entry.label,
			})
		}
	}

	if len(rows) == 0 {
		issues = append(issues, ProgressIssue{
			Severity: "error",
			Code:     "progress.no_rows",
			Message:  "制作进度表没有任何数据行",
			Line:     headerIndex + 1,
		})
	}

	titles := make([]string, 0, len(opts.Documents))
	for _, document := range opts.Documents {
		if strings.TrimSpace(document.Title) != "" {
			titles = append(titles, document.Title)
		}
	}

	for _, entry := range rows {
		// Without a document list we cannot judge existence; only check structure.
		if len(titles) == 0 {
			break
		}
		if !looksLikeDocumentReference(entry.target) {
			continue
		}
		if !mentionsAnyDocument(entry.target, titles) {
			issues = append(issues, ProgressIssue{
				Severity: "error",
				Code:     "progress.unknown_document",
				Message:  fmt.Sprintf("目标文档「%s」在项目里不存在，进度表不能引用未落盘的文档", strings.TrimSpace(entry.target)),
				Line:     entry.line,
				Row:      entry.label,
			})
		}
	}

	for _, document := range opts.Documents {
		kind, tracked := progressTrackedCategories[strings.TrimSpace(document.Category)]
		if !tracked {
			continue
		}
		mentioned := false
		for _, entry := range rows {
			if mentionsDocument(entry.target, document.Title) {
				mentioned = true
				break
			}
		}
		if !mentioned {
			issues = append(issues, ProgressIssue{
				Severity: "error",
				Code:     "progress.missing_row",
				Message:  fmt.Sprintf("项目里已有%s「%s」，进度表却没有对应行；写完的文档必须在表里标成已核验完成", kind, document.Title),
				Line:     0,
				Row:      document.Title,
			})
		}
	}

	return issues
}

type progressColumns struct {
	label   int
	target  int
	status  int
	next    int
	minimum []int
}

func findProgressTableHeader(lines []string) (int, progressColumns) {
	for i, line := range lines {
		trimmed := strings.TrimSpace(line)
		if !strings.HasPrefix(trimmed, "|") || !strings.Contains(trimmed, "实际状态") {
			continue
		}
		cells := splitProgressRow(trimmed)
		columns := progressColumns{label: 0, target: 1, status: 2, next: 3, minimum: []int{0, 0, 0}}
		for index, cell := range cells {
			switch {
			case strings.Contains(cell, "实际状态"):
				columns.status = index
			case strings.Contains(cell, "下一动作") || strings.Contains(cell, "缺项"):
				columns.next = index
			case strings.Contains(cell, "目标文档"):
				columns.target = index
			case strings.Contains(cell, "类别") || strings.Contains(cell, "条目"):
				columns.label = index
			}
		}
		return i, columns
	}
	return -1, progressColumns{}
}

func splitProgressRow(line string) []string {
	trimmed := strings.Trim(strings.TrimSpace(line), "|")
	parts := strings.Split(trimmed, "|")
	cells := make([]string, 0, len(parts))
	for _, part := range parts {
		cells = append(cells, strings.TrimSpace(part))
	}
	return cells
}

func isProgressSeparatorRow(line string) bool {
	for _, char := range line {
		switch char {
		case '|', '-', ':', ' ':
		default:
			return false
		}
	}
	return true
}

func cellAt(cells []string, index int) string {
	if index < 0 || index >= len(cells) {
		return ""
	}
	return cells[index]
}

func isProgressStatus(status string) bool {
	for _, allowed := range progressStatuses {
		if status == allowed {
			return true
		}
	}
	return false
}

func hasNextAction(next string) bool {
	trimmed := strings.TrimSpace(next)
	switch trimmed {
	case "", "-", "—", "无", "略":
		return false
	}
	return true
}

func looksLikeDocumentReference(target string) bool {
	trimmed := strings.TrimSpace(target)
	return strings.Contains(trimmed, "｜") || strings.Contains(trimmed, ".md")
}

// normalizeDocumentTitle strips decoration so "立项书｜X.md" matches the stored title "立项书｜X".
func normalizeDocumentTitle(title string) string {
	normalized := strings.TrimSpace(title)
	normalized = strings.ReplaceAll(normalized, "`", "")
	normalized = strings.TrimSuffix(normalized, ".md")
	normalized = strings.ReplaceAll(normalized, " ", "")
	normalized = strings.ReplaceAll(normalized, "　", "")
	return normalized
}

func mentionsDocument(target string, title string) bool {
	cell := normalizeDocumentTitle(target)
	document := normalizeDocumentTitle(title)
	if cell == "" || document == "" {
		return false
	}
	if strings.Contains(cell, document) {
		return true
	}
	// Shorthand such as "角色册各角色 H2" still identifies the document.
	return len(cell) >= 3 && strings.Contains(document, cell)
}

func mentionsAnyDocument(target string, titles []string) bool {
	for _, title := range titles {
		if mentionsDocument(target, title) {
			return true
		}
	}
	return false
}
