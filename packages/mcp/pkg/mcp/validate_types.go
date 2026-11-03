package mcp

// CheckDocumentInput asks the host to validate a document against the
// project-wide structure rules. Either Content is provided directly (checked
// as-is) or DocumentID is given and the stored document is read first.
type CheckDocumentInput struct {
	DocumentID string `json:"documentId,omitempty" jsonschema:"要校验的文档 ID；与 content 二选一，content 为空时按此 ID 读取。"`
	Content    string `json:"content,omitempty" jsonschema:"直接给 markdown 正文；非空时优先校验这段文本。"`
	Category   string `json:"category,omitempty" jsonschema:"文档类型；支持 storyboard、progress、sop，缺省按 storyboard 处理。"`
	SOPDir     string `json:"sopDir,omitempty" jsonschema:"category 为 sop 时的项目相对目录，例如 SOP/任务名。"`
}

// DocumentIssue is one problem reported by check_document.
type DocumentIssue struct {
	Severity string `json:"severity" jsonschema:"error 或 warning。"`
	Code     string `json:"code" jsonschema:"稳定错误码，例如 storyboard.no_shots。"`
	Message  string `json:"message" jsonschema:"给人看的中文说明。"`
	Line     int    `json:"line" jsonschema:"问题所在行号；0 表示整篇。"`
	Shot     string `json:"shot,omitempty" jsonschema:"问题所在的镜头标题。"`
}

// CheckDocumentOutput reports whether a document passes and what failed.
type CheckDocumentOutput struct {
	OK           bool            `json:"ok" jsonschema:"是否没有 error（warning 不影响 ok）。"`
	DocumentID   string          `json:"documentId,omitempty" jsonschema:"被校验的文档 ID。"`
	Category     string          `json:"category" jsonschema:"实际使用的文档类型。"`
	ErrorCount   int             `json:"errorCount" jsonschema:"error 数量。"`
	WarningCount int             `json:"warningCount" jsonschema:"warning 数量。"`
	Issues       []DocumentIssue `json:"issues" jsonschema:"逐条问题；通过时为空数组。"`
}
