package generation

import (
	"encoding/json"
	"fmt"
	"io"
	"regexp"
	"strings"
)

var storyboardOutputField = regexp.MustCompile(`^([ \t]*(?:[-*+]\s+)?([^：:\r\n]+)[：:][ \t]*)(.*?)(\r?)$`)

var storyboardEditableFields = map[string]bool{
	"动作": true, "演法": true, "情绪": true, "描述": true, "台词": true,
	"声音": true, "声音表现": true, "发声": true, "发声方式": true, "语气": true, "音色": true,
	"光线": true, "光影": true, "灯光": true, "画面": true, "镜头": true, "构图": true,
	"氛围": true, "视角": true, "机位": true, "运镜": true,
}

type storyboardFieldChange struct {
	Line  int    `json:"line"`
	Value string `json:"value"`
}

type storyboardOptimizationOutput struct {
	Changes  []storyboardFieldChange `json:"changes"`
	Conflict string                  `json:"conflict"`
}

// storyboardOptimizationPrompt adds a machine-readable contract to the existing
// optimizer message; line numbers refer to the original, unmodified template.
func storyboardOptimizationPrompt(prompt string, meta *GenerationPromptOptimizationMeta) string {
	if meta == nil || !meta.Storyboard {
		return prompt
	}
	var fields strings.Builder
	for index, line := range strings.Split(meta.Source, "\n") {
		field := storyboardOutputField.FindStringSubmatch(line)
		if len(field) != 0 && storyboardEditableFields[strings.TrimSpace(field[2])] {
			fmt.Fprintf(&fields, "第%d行：%s\n", index+1, strings.TrimSpace(field[2]))
		}
	}
	return prompt + "\n\n输出格式要求（优先于其他输出格式要求）：只返回一个 JSON 对象，不要 Markdown 或解释。" +
		"格式为 {\"changes\":[{\"line\":行号,\"value\":\"修改后的完整字段内容\"}],\"conflict\":\"\"}。" +
		"只返回需要修改的字段，value 不含字段名；字段内容可以分行展开，但不能添加新的字段或区块。不得修改未列出的行。" +
		"需要报告无法解决的连续性冲突时，changes 为空，conflict 写明问题；没有冲突时 conflict 为空。\n可修改字段：\n" + fields.String()
}

// mergeStoryboardChanges applies model-proposed field values to the original
// lines, preserving every other byte of the user's template.
func mergeStoryboardChanges(meta *GenerationPromptOptimizationMeta, raw string) (string, error) {
	if meta == nil || !meta.Storyboard {
		return raw, nil
	}
	var output storyboardOptimizationOutput
	decoder := json.NewDecoder(strings.NewReader(cleanPromptOptimizationOutput(raw)))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&output); err != nil {
		return "", fmt.Errorf("视频提示词优化未返回有效的结构化结果，已保留原文：%w", err)
	}
	if err := decoder.Decode(&struct{}{}); err != io.EOF {
		return "", fmt.Errorf("视频提示词优化结果包含额外内容，已保留原文")
	}
	if strings.TrimSpace(output.Conflict) != "" {
		return "", fmt.Errorf("分镜连续性冲突：%s", strings.TrimSpace(output.Conflict))
	}
	if output.Changes == nil {
		return "", fmt.Errorf("视频提示词优化结果缺少字段修改列表，已保留原文")
	}
	lines := strings.Split(meta.Source, "\n")
	fieldNames := make(map[string]bool)
	for _, line := range lines {
		field := storyboardOutputField.FindStringSubmatch(line)
		if len(field) != 0 {
			fieldNames[strings.TrimSpace(field[2])] = true
		}
	}
	seen := make(map[int]bool, len(output.Changes))
	for _, change := range output.Changes {
		index := change.Line - 1
		if index < 0 || index >= len(lines) || seen[index] {
			return "", fmt.Errorf("视频提示词优化包含无效或重复行号，已保留原文")
		}
		seen[index] = true
		field := storyboardOutputField.FindStringSubmatch(lines[index])
		if len(field) == 0 || !storyboardEditableFields[strings.TrimSpace(field[2])] {
			return "", fmt.Errorf("视频提示词优化试图修改受保护的第 %d 行，已保留原文", change.Line)
		}
		value := strings.ReplaceAll(change.Value, "\r\n", "\n")
		if strings.TrimSpace(value) == "" || strings.ContainsRune(value, '\r') {
			return "", fmt.Errorf("视频提示词优化的第 %d 行内容为空或包含无效换行，已保留原文", change.Line)
		}
		for _, continuation := range strings.Split(value, "\n")[1:] {
			nextField := storyboardOutputField.FindStringSubmatch(continuation)
			if len(nextField) != 0 && fieldNames[strings.TrimSpace(nextField[2])] {
				return "", fmt.Errorf("视频提示词优化在字段内容中添加了已有字段「%s」，已保留原文", strings.TrimSpace(nextField[2]))
			}
		}
		if field[4] == "\r" {
			value = strings.ReplaceAll(value, "\n", "\r\n")
		}
		lines[index] = field[1] + value + field[4]
	}
	return strings.Join(lines, "\n"), nil
}
