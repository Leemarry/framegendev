package agent

import (
	"fmt"
	"os"
	"strings"

	"github.com/mediago-dev/mediago-drama/packages/mcp/pkg/sop"
)

func snapshotSOP(workDir string) (map[string]string, error) {
	root, err := os.OpenRoot(workDir)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	return sop.Snapshot(root)
}

func reconcileSOPRun(workDir string, before map[string]string, beforeErr error, prompt string) string {
	if beforeErr != nil {
		return fmt.Sprintf("SOP 对账失败，无法确认任务进度：%v", beforeErr)
	}
	root, err := os.OpenRoot(workDir)
	if err != nil {
		return fmt.Sprintf("SOP 对账失败，无法确认任务进度：%v", err)
	}
	defer root.Close()
	after, err := sop.Snapshot(root)
	if err != nil {
		return fmt.Sprintf("SOP 对账失败，无法确认任务进度：%v", err)
	}
	changed := sop.Changed(before, after)
	if len(changed) == 0 {
		for dir := range after {
			if strings.Contains(prompt, dir) {
				changed = append(changed, dir)
			}
		}
	}
	if len(changed) == 0 {
		if strings.Contains(prompt, "`sop`") || strings.Contains(prompt, "/sop") {
			if len(after) == 1 {
				for dir := range after {
					changed = append(changed, dir)
				}
			} else {
				return "SOP 本轮没有更新任务记录。请确认任务是否已建立或选择要继续的任务。"
			}
		}
		if len(changed) == 0 {
			return ""
		}
	}
	var problems []string
	for _, dir := range changed {
		for _, issue := range sop.Validate(root, dir) {
			problems = append(problems, fmt.Sprintf("%s：%s", dir, issue.Message))
		}
	}
	if len(problems) == 0 {
		return ""
	}
	return "SOP 对账发现未完成或需要核实的事项：\n- " + strings.Join(problems, "\n- ") + "\n请继续此任务以处理剩余事项。"
}
