package dshacp

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"strings"
)

// Check statuses used by Diagnose.
const (
	CheckOK    = "ok"
	CheckWarn  = "warn"
	CheckError = "error"
)

// Check is one item of a backend self-check.
type Check struct {
	Name   string `json:"name"`
	Status string `json:"status"`
	Detail string `json:"detail"`
	Hint   string `json:"hint,omitempty"`
}

// Report is the self-check result for the local DeepSeek Harness.
type Report struct {
	State   string  `json:"state"`
	Summary string  `json:"summary"`
	Checks  []Check `json:"checks"`
}

// Diagnose verifies that the local DeepSeek Harness can actually serve the
// project: launcher, profile, credentials and models. It never calls a model,
// so it costs nothing and is safe to run whenever the user opens settings.
func Diagnose(ctx context.Context, command, profile, home string) Report {
	report := Report{State: CheckOK}

	launcher, launcherCheck := checkLauncher(command)
	report.Checks = append(report.Checks, launcherCheck)

	runner := &CLIRunner{Command: launcher, Profile: profile, Home: home}
	dump, dumpErr := runner.DumpConfig(ctx)
	configCheck := Check{Name: "配置", Status: CheckOK, Detail: "profile 已加载"}
	if dumpErr != nil {
		configCheck = Check{
			Name:   "配置",
			Status: CheckError,
			Detail: dumpErr.Error(),
			Hint:   "确认 dsh.path 指向本机 dsh.cmd，且 profile 名称正确。",
		}
	}
	report.Checks = append(report.Checks, configCheck)

	if dumpErr == nil {
		report.Checks = append(report.Checks, checkCredentials(home, ParseAPIKeyEnvNames(dump)))
		report.Checks = append(report.Checks, checkModels(dump))
	}

	report.State, report.Summary = summarize(report.Checks)
	return report
}

func checkLauncher(command string) (string, Check) {
	command = strings.TrimSpace(command)
	if command == "" {
		for _, name := range []string{"dsh.cmd", "dsh.exe", "dsh"} {
			if path, err := exec.LookPath(name); err == nil {
				return path, Check{Name: "启动器", Status: CheckOK, Detail: path}
			}
		}
		return "", Check{
			Name:   "启动器",
			Status: CheckError,
			Detail: "PATH 里找不到 dsh",
			Hint:   "在 server.yaml 的 dsh.path 填本机 dsh.cmd 路径。",
		}
	}
	if info, err := os.Stat(command); err != nil || info.IsDir() {
		return command, Check{
			Name:   "启动器",
			Status: CheckError,
			Detail: fmt.Sprintf("路径不可用：%s", command),
			Hint:   "检查 server.yaml 的 dsh.path。",
		}
	}
	return command, Check{Name: "启动器", Status: CheckOK, Detail: command}
}

// checkCredentials reports where each required key comes from. The adapter
// injects keys found in the DSH credential store, so a key there is a pass.
func checkCredentials(home string, names []string) Check {
	if len(names) == 0 {
		return Check{Name: "凭据", Status: CheckOK, Detail: "该 profile 不需要额外密钥"}
	}
	store := readCredentialRefs(credentialHome(home))
	details := make([]string, 0, len(names))
	missing := make([]string, 0, len(names))
	for _, name := range names {
		switch {
		case strings.TrimSpace(os.Getenv(name)) != "":
			details = append(details, name+"：环境变量")
		case strings.TrimSpace(store[name]) != "":
			details = append(details, name+"：DSH 凭据库")
		default:
			details = append(details, name+"：缺失")
			missing = append(missing, name)
		}
	}
	detail := strings.Join(details, "；")
	if len(missing) > 0 {
		return Check{
			Name:   "凭据",
			Status: CheckError,
			Detail: detail,
			Hint: fmt.Sprintf(
				"在 DSH 应用的 Models 页面保存 %s，或设置同名环境变量后重启后端。",
				strings.Join(missing, "、"),
			),
		}
	}
	return Check{Name: "凭据", Status: CheckOK, Detail: detail}
}

func checkModels(dump string) Check {
	models, defaults := ParseModels(dump)
	if len(models) == 0 {
		return Check{
			Name:   "模型",
			Status: CheckWarn,
			Detail: "profile 未声明可选模型，将使用默认模型",
		}
	}
	current := defaults.Model
	if current == "" {
		current = models[0].ID
	}
	return Check{
		Name:   "模型",
		Status: CheckOK,
		Detail: fmt.Sprintf("当前 %s，共 %d 个可选", current, len(models)),
	}
}

func summarize(checks []Check) (string, string) {
	failures := make([]string, 0, len(checks))
	warnings := 0
	for _, check := range checks {
		switch check.Status {
		case CheckError:
			failures = append(failures, check.Name)
		case CheckWarn:
			warnings++
		}
	}
	if len(failures) > 0 {
		return CheckError, "不可用：" + strings.Join(failures, "、") + " 未通过"
	}
	if warnings > 0 {
		return CheckOK, "可用（有提示）"
	}
	return CheckOK, "可用"
}
