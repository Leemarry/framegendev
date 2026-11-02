package agent

import (
	"crypto/sha256"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sync"
)

// resolveDSHAdapter locates our adapter, independently of the user's Harness.
func resolveDSHAdapter(binDir string) cliRuntime {
	if binDir != "" {
		path := filepath.Join(binDir, dshAgentBackendID, "agent.json")
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			manifest, err := loadAgentManifest(binDir, dshAgentBackendID)
			if err != nil {
				return cliRuntime{err: err}
			}
			argv := manifestArgv(binDir, dshAgentBackendID, manifest)
			return cliRuntime{argv: argv, source: "应用运行包", err: regularCLI(argv[0])}
		}
	}
	if path, err := exec.LookPath(dshAgentBackendCommand); err == nil {
		return cliRuntime{argv: []string{path}, source: "PATH"}
	}
	// The documented go-run development entry runs from the repository root.
	if _, err := os.Stat("go.work"); err == nil {
		name := dshAgentBackendCommand
		if runtime.GOOS == "windows" {
			name += ".exe"
		}
		path, err := filepath.Abs(filepath.Join("bin", "dsh-acp", name))
		if err == nil && regularCLI(path) == nil {
			if runtime.GOOS == "windows" {
				path, err = installDevelopmentAdapter(path)
			}
			return cliRuntime{argv: []string{path}, source: "开发运行包", err: err}
		}
	}
	return cliRuntime{argv: []string{dshAgentBackendCommand}, err: fmt.Errorf("缺少应用的 DeepSeek 适配器；请修复或更新应用，开发环境运行 task build:dsh-agent")}
}

// installDevelopmentAdapter avoids Windows execution restrictions attached to
// repository builds. Content-addressed copies also allow rebuilding while a
// previous session is still running. Packaged applications use their manifest.
var developmentAdapterMu sync.Mutex

func installDevelopmentAdapter(source string) (string, error) {
	developmentAdapterMu.Lock()
	defer developmentAdapterMu.Unlock()
	data, err := os.ReadFile(source)
	if err != nil {
		return "", err
	}
	root, err := os.UserCacheDir()
	if err != nil {
		return "", err
	}
	digest := sha256.Sum256(data)
	dir := filepath.Join(root, "MediaGoDrama", "runtime", "dsh", fmt.Sprintf("%x", digest))
	target := filepath.Join(dir, filepath.Base(source))
	if existing, err := os.ReadFile(target); err == nil && sha256.Sum256(existing) == digest {
		return target, nil
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return "", fmt.Errorf("创建开发适配器目录: %w", err)
	}
	// Copy bytes to the final executable name: some Windows application
	// virtualization layers cannot rename a temporary file into an executable.
	// The lock prevents this process from launching an incomplete copy.
	if err := os.WriteFile(target, data, 0700); err != nil {
		return "", fmt.Errorf("安装开发适配器: %w", err)
	}
	copied, err := os.ReadFile(target)
	if err != nil {
		return "", err
	}
	if sha256.Sum256(copied) != digest {
		return "", fmt.Errorf("开发适配器校验失败")
	}
	return target, nil
}
