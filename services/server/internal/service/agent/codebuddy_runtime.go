package agent

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

type cliRuntime struct {
	argv   []string
	source string
	err    error
}

// resolveCodeBuddy is shared by diagnostics and launches. A broken explicit
// selection never falls through to a different account's installation.
func resolveCodeBuddy(binDir, override string) cliRuntime {
	if path := strings.TrimSpace(override); path != "" {
		return codeBuddyEntry(path, "指定路径")
	}
	if binDir != "" {
		manifestPath := filepath.Join(binDir, codeBuddyBackendID, "agent.json")
		if _, err := os.Stat(manifestPath); !os.IsNotExist(err) {
			manifest, err := loadAgentManifest(binDir, codeBuddyBackendID)
			if err != nil {
				return cliRuntime{argv: []string{manifestPath}, err: err}
			}
			argv := manifestArgv(binDir, codeBuddyBackendID, manifest)
			return cliRuntime{argv: argv, source: "应用运行包", err: regularCLI(argv[0])}
		}
		entry := filepath.Join(binDir, codeBuddyBackendID, "node_modules", "@tencent-ai", "codebuddy-code", "bin", "codebuddy")
		if _, err := os.Stat(filepath.Dir(entry)); !os.IsNotExist(err) {
			return codeBuddyEntry(entry, "应用运行包")
		}
	}
	for _, name := range []string{"codebuddy", "codebuddy.cmd", "cbc"} {
		if path, err := exec.LookPath(name); err == nil {
			return codeBuddyEntry(path, "PATH")
		}
	}
	home, _ := os.UserHomeDir()
	name := "codebuddy"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	candidates := []string{}
	if runtime.GOOS == "windows" {
		if root := strings.TrimSpace(os.Getenv("LOCALAPPDATA")); root != "" {
			candidates = append(candidates, filepath.Join(root, "codebuddy", "bin", name))
		}
	}
	if home != "" {
		candidates = append(candidates, filepath.Join(home, ".local", "bin", name))
	}
	if runtime.GOOS == "windows" {
		if root := strings.TrimSpace(os.Getenv("APPDATA")); root != "" {
			candidates = append(candidates, filepath.Join(root, "npm", "node_modules", "@tencent-ai", "codebuddy-code", "bin", "codebuddy"))
		}
	}
	for _, path := range candidates {
		if regularCLI(path) == nil {
			return codeBuddyEntry(path, "用户安装目录")
		}
	}
	return cliRuntime{argv: []string{"codebuddy", "--acp"}, err: fmt.Errorf("未找到官方 CodeBuddy CLI；安装 WorkBuddy 桌面程序不等于安装了独立 CLI")}
}

func codeBuddyEntry(path, source string) cliRuntime {
	entry := filepath.Clean(path)
	// Desktop lite bundles require a private host protocol and cannot be used
	// with the official standalone --acp launch contract.
	if strings.Contains(strings.ToLower(filepath.ToSlash(entry)), "/app.asar.unpacked/") {
		return cliRuntime{argv: []string{entry, "--acp"}, err: fmt.Errorf("请选择官方独立 CodeBuddy CLI，WorkBuddy 内置精简包不支持此接入方式")}
	}
	ext := strings.ToLower(filepath.Ext(entry))
	if ext == ".cmd" || ext == ".bat" || ext == ".ps1" {
		// Resolve the npm package entry instead of executing a shell wrapper.
		entry = filepath.Join(filepath.Dir(entry), "node_modules", "@tencent-ai", "codebuddy-code", "bin", "codebuddy")
	}
	argv := []string{entry, "--acp"}
	if strings.HasSuffix(filepath.ToSlash(entry), "/bin/codebuddy") && strings.Contains(filepath.ToSlash(entry), "/node_modules/") || ext == ".js" || ext == ".mjs" || ext == ".cjs" {
		node := "node"
		if adjacent := filepath.Join(filepath.Dir(path), "node.exe"); runtime.GOOS == "windows" && regularCLI(adjacent) == nil {
			node = adjacent
		}
		argv = []string{node, entry, "--acp"}
	}
	err := regularCLI(entry)
	if err == nil && len(argv) == 3 {
		if _, e := exec.LookPath(argv[0]); e != nil {
			err = fmt.Errorf("npm 版 CLI 需要 Node.js 18.20+；也可安装官方原生 CLI（无需 Node.js）")
		}
	}
	return cliRuntime{argv: argv, source: source, err: err}
}

func regularCLI(path string) error {
	info, err := os.Stat(path)
	if err != nil {
		return fmt.Errorf("程序路径不可用 %s: %w", path, err)
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("程序路径不是文件: %s", path)
	}
	return nil
}
