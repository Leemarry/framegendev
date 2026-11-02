package dshacp

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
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
	if launcherCheck.Status == CheckError {
		report.State, report.Summary = summarize(report.Checks)
		return report
	}

	runner := &CLIRunner{Command: launcher, Profile: profile, Home: home}
	dump, dumpErr := runner.DumpConfig(ctx)
	configCheck := Check{Name: "配置", Status: CheckOK, Detail: configDetail(runner)}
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
		catalog := ParseCatalog(dump)
		report.Checks = append(report.Checks, checkCredentials(home, catalog))
		report.Checks = append(report.Checks, checkModels(home, catalog))
	}

	report.State, report.Summary = summarize(report.Checks)
	return report
}

// DiscoverLauncher resolves a configured or commonly installed DSH launcher.
// The returned path is suitable for both diagnostics and the real child
// process, so a packaged app does not depend on one developer's absolute path.
func DiscoverLauncher(command string) string {
	if value := strings.TrimSpace(command); value != "" {
		if filepath.Base(value) == value {
			if path, err := exec.LookPath(value); err == nil {
				return path
			}
		}
		return value
	}
	for _, name := range []string{"dsh.cmd", "dsh.exe", "dsh"} {
		if path, err := exec.LookPath(name); err == nil {
			return path
		}
	}
	for _, candidate := range defaultLauncherCandidates() {
		if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
			return candidate
		}
	}
	return ""
}

// Launcher resolves where the DSH CLI lives: explicit config, PATH, or the
// standard desktop install location. It reports an error when nothing is
// runnable, without spawning a model request.
func Launcher(command string) (string, error) {
	resolved := DiscoverLauncher(command)
	if resolved == "" {
		return "", fmt.Errorf("PATH 和常见安装目录里都找不到 dsh")
	}
	if info, err := os.Stat(resolved); err != nil || info.IsDir() {
		return resolved, fmt.Errorf("路径不可用：%s", resolved)
	}
	return resolved, nil
}

func defaultLauncherCandidates() []string {
	if runtime.GOOS != "windows" {
		return nil
	}
	paths := make([]string, 0, 4)
	for _, root := range []string{
		os.Getenv("LOCALAPPDATA"),
		os.Getenv("ProgramFiles"),
		os.Getenv("ProgramFiles(x86)"),
	} {
		root = strings.TrimSpace(root)
		if root == "" {
			continue
		}
		paths = append(paths,
			filepath.Join(root, "Programs", "DeepSeek Harness", "resources", "runtime", "cli", "bin", "dsh.cmd"),
			filepath.Join(root, "DeepSeek Harness", "resources", "runtime", "cli", "bin", "dsh.cmd"),
		)
	}
	return paths
}

// TextRoute picks the provider route and model a text-only turn should run
// with. It honours credential availability, so a profile whose default provider
// has no key still runs on a route that can authenticate — running the profile
// default blindly fails with MISSING_CREDENTIAL even when other routes are fine.
func TextRoute(ctx context.Context, runner CommandRunner) (route, model string, err error) {
	_, selection, err := resolveCatalog(ctx, runner, credentialAvailable(runner))
	return selection.Route, selection.Model, err
}

// configDetail says where the provider list came from: the DSH app's Models
// page, or the profile's own copy. The settings page shows it so an edit that
// never reached the project is visible instead of looking like a broken model.
func configDetail(runner *CLIRunner) string {
	overlay, err := runner.providerOverlay()
	if err != nil || len(overlay.Routes) == 0 {
		return "profile 已加载（使用 profile 自带供应商）"
	}
	return "profile 已加载（供应商跟随 DSH 应用：" + strings.Join(overlay.Routes, "、") + "）"
}

func checkLauncher(command string) (string, Check) {
	path, err := Launcher(command)
	if err != nil {
		hint := "安装 DeepSeek Harness 并配置模型后重新检测；也可在下方手动选择 dsh.cmd。"
		if strings.TrimSpace(command) != "" {
			hint = "检查下方指定的程序路径，或恢复自动检测。"
		}
		return path, Check{Name: "启动器", Status: CheckError, Detail: err.Error(), Hint: hint}
	}
	return path, Check{Name: "启动器", Status: CheckOK, Detail: path}
}

// checkCredentials reports which route the backend will actually run with.
//
// The check passes when *any* declared route can authenticate, not when every
// one can: a profile routinely keeps a stale relay alongside a working one, and
// DSH only needs the route the turn names. Reporting a hard failure for a route
// the adapter already routes around would make the self-check disagree with
// every real run.
func checkCredentials(home string, catalog Catalog) Check {
	available := credentialResolver(home)
	if len(catalog.Providers) == 0 {
		// A profile with no `providers:` map authenticates through DSH's own
		// built-in routes, which this adapter does not manage. Claiming a
		// credential problem here would be a guess, not a check.
		return Check{Name: "凭据", Status: CheckOK, Detail: "该 profile 不需要额外密钥"}
	}
	selection, usable := SelectProvider(catalog, available)
	if !usable {
		missing := make([]string, 0, len(catalog.Providers))
		for _, provider := range catalog.Providers {
			if name := strings.TrimSpace(provider.APIKeyEnv); name != "" {
				missing = append(missing, name)
			}
		}
		return Check{
			Name:   "凭据",
			Status: CheckError,
			Detail: providerDigest(catalog, available),
			Hint: fmt.Sprintf(
				"在 DSH 应用的 Models 页面保存 %s，或设置同名环境变量后重启后端。",
				strings.Join(missing, "、"),
			),
		}
	}
	detail := "使用 " + selection.Route
	if source := routeSource(catalog, selection.Route, available); source != "" {
		detail += "（" + source + "）"
	}
	if skipped := staleRoutes(catalog, selection.Route, available); len(skipped) > 0 {
		detail += "；跳过 " + strings.Join(skipped, "、")
	}
	return Check{Name: "凭据", Status: CheckOK, Detail: detail}
}

// providerDigest lists every route and whether its key resolves, so the user can
// see which one to fix instead of a bare "credential missing".
func providerDigest(catalog Catalog, available func(string) bool) string {
	parts := make([]string, 0, len(catalog.Providers))
	for _, provider := range catalog.Providers {
		name := strings.TrimSpace(provider.APIKeyEnv)
		switch {
		case name == "":
			parts = append(parts, provider.Route+"：无需密钥")
		case available(name):
			parts = append(parts, provider.Route+"：可用")
		default:
			parts = append(parts, provider.Route+"："+name+" 缺失")
		}
	}
	return strings.Join(parts, "；")
}

// routeSource names where the selected route's key comes from.
func routeSource(catalog Catalog, route string, available func(string) bool) string {
	provider, ok := catalog.provider(route)
	if !ok {
		return ""
	}
	name := strings.TrimSpace(provider.APIKeyEnv)
	switch {
	case name == "":
		return "无需密钥"
	case strings.TrimSpace(os.Getenv(name)) != "":
		return name + "：环境变量"
	case available(name):
		return name + "：DSH 凭据库"
	}
	return ""
}

// staleRoutes names the routes skipped because their key does not resolve.
func staleRoutes(catalog Catalog, selected string, available func(string) bool) []string {
	skipped := make([]string, 0, len(catalog.Providers))
	for _, provider := range catalog.Providers {
		name := strings.TrimSpace(provider.APIKeyEnv)
		if provider.Route == selected || name == "" || available(name) {
			continue
		}
		skipped = append(skipped, provider.Route)
	}
	return skipped
}

// checkModels reports the model the backend will actually ask for. It resolves
// the route the same way a run does, so the picker never advertises the models
// of a route the turn is routed away from.
func checkModels(home string, catalog Catalog) Check {
	selection, _ := SelectProvider(catalog, credentialResolver(home))
	models := selection.Models
	if len(models) == 0 {
		models = catalog.Models
	}
	if len(models) == 0 {
		return Check{
			Name:   "模型",
			Status: CheckWarn,
			Detail: "profile 未声明可选模型，将使用默认模型",
		}
	}
	current := selection.Model
	if current == "" {
		current = models[0].ID
	}
	detail := fmt.Sprintf("当前 %s，共 %d 个可选", current, len(models))
	if route := strings.TrimSpace(selection.Route); route != "" {
		detail += "（provider " + route + "）"
	}
	return Check{Name: "模型", Status: CheckOK, Detail: detail}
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
