package codexapp

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// Launch describes one resolved native Codex invocation. Environment stays server-side.
type Launch struct {
	Executable string
	Home       string
	Env        map[string]string
}

// ResolveExecutable resolves local Codex without falling back to a bundled older CLI.
func ResolveExecutable(explicit string) (string, string, error) {
	candidate, source := strings.TrimSpace(explicit), "explicit"
	if candidate == "" {
		candidate, source = strings.TrimSpace(os.Getenv("CODEX_APP_RUNTIME_CLI_PATH")), "desktop"
	}
	if candidate != "" {
		path, err := exec.LookPath(candidate)
		if err != nil {
			return "", source, Failure("resolve", fmt.Errorf("找不到本机 Codex 程序 %q: %w", candidate, err))
		}
		return path, source, nil
	}
	path, err := exec.LookPath("codex")
	if err != nil {
		return "", "path", Failure("resolve", fmt.Errorf("请安装 Codex 或在高级设置指定程序路径: %w", err))
	}
	return path, "path", nil
}

// Home resolves a user-specified directory or the native Codex home.
func Home(override string) (string, error) {
	home := strings.TrimSpace(override)
	if home == "" {
		home = strings.TrimSpace(os.Getenv("CODEX_HOME"))
	}
	if home == "" {
		root, err := os.UserHomeDir()
		if err != nil {
			return "", err
		}
		home = filepath.Join(root, ".codex")
	}
	if !filepath.IsAbs(home) {
		return "", fmt.Errorf("Codex 配置目录必须是绝对路径")
	}
	return filepath.Clean(home), nil
}

// Command handles native executables and npm launchers on Windows.
func Command(ctx context.Context, executable string, args ...string) *exec.Cmd {
	return platformCommand(ctx, executable, args...)
}

func launchEnv(options Launch) []string {
	overrides := map[string]string{}
	proxyExclusions := []string{}
	for k, v := range options.Env {
		if strings.EqualFold(k, "no_proxy") {
			proxyExclusions = append(proxyExclusions, v)
			continue
		}
		overrides[k] = v
	}
	if options.Home != "" {
		overrides["CODEX_HOME"] = options.Home
	}
	env := []string{}
	for _, item := range os.Environ() {
		key, value, _ := strings.Cut(item, "=")
		if strings.EqualFold(key, "no_proxy") {
			proxyExclusions = append(proxyExclusions, value)
			continue
		}
		// These connect children to the hosting desktop conversation, not this app's session.
		switch key {
		case "CODEX_THREAD_ID", "CODEX_SESSION_ID", "CODEX_APP_TOOLS_PIPE_PATH", "CODEX_INTERNAL_ORIGINATOR_OVERRIDE", "CODEX_CONFIG":
			continue
		}
		if _, ok := overrides[key]; !ok {
			env = append(env, item)
		}
	}
	for k, v := range overrides {
		env = append(env, k+"="+v)
	}
	proxyExclusions = append(proxyExclusions, "localhost", "127.0.0.1", "::1")
	noProxy := strings.Join(proxyExclusions, ",")
	env = append(env, "NO_PROXY="+noProxy, "no_proxy="+noProxy)
	return env
}
