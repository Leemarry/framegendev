package agent

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/pathpicker"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/dshacp"
)

// BackendPathStore persists machine-local program paths, never credentials.
type BackendPathStore interface {
	GetAppSetting(string) (string, bool, error)
	SetAppSetting(string, string) error
}

// BackendPath is an optional executable override; empty enables auto discovery.
type BackendPath struct {
	Path string `json:"path"`
}

// ConfigurePathStore loads path overrides without changing user project data.
func (store *AgentBackendService) ConfigurePathStore(settings BackendPathStore) error {
	if settings == nil {
		return nil
	}
	values := map[string]string{}
	for _, id := range []string{dshAgentBackendID, codeBuddyBackendID} {
		value, found, err := settings.GetAppSetting("agent.path." + id)
		if err != nil {
			return fmt.Errorf("reading agent path: %w", err)
		}
		if found {
			values[id] = value
		}
	}
	store.mu.Lock()
	defer store.mu.Unlock()
	store.pathStore = settings
	if value, ok := values[dshAgentBackendID]; ok {
		store.dshCommand = value
	}
	if value, ok := values[codeBuddyBackendID]; ok {
		store.codeBuddyPath = value
	}
	return nil
}

// Path returns the configured executable override.
func (store *AgentBackendService) Path(id string) (BackendPath, error) {
	store.mu.RLock()
	defer store.mu.RUnlock()
	switch id {
	case dshAgentBackendID:
		return BackendPath{Path: store.dshCommand}, nil
	case codeBuddyBackendID:
		return BackendPath{Path: store.codeBuddyPath}, nil
	default:
		return BackendPath{}, ErrUnknownAgentBackend
	}
}

// SavePath validates and persists an override before publishing it to new runs.
func (store *AgentBackendService) SavePath(id string, path string) error {
	if id != dshAgentBackendID && id != codeBuddyBackendID {
		return ErrUnknownAgentBackend
	}
	path = strings.TrimSpace(path)
	if path != "" {
		if !filepath.IsAbs(path) {
			return fmt.Errorf("请选择程序文件的绝对路径")
		}
		var err error
		path, err = resolveBackendPath(id, path)
		if err != nil {
			return err
		}
		if id == codeBuddyBackendID {
			if err := codeBuddyEntry(path, "指定路径").err; err != nil {
				return err
			}
		}
	}
	if path == "" {
		store.mu.RLock()
		current, binDir := store.codeBuddyPath, store.binDir
		if id == dshAgentBackendID {
			current = store.dshCommand
		}
		store.mu.RUnlock()
		if current != "" {
			var err error
			if id == codeBuddyBackendID {
				err = resolveCodeBuddy(binDir, "").err
			} else {
				_, err = dshacp.Launcher("")
			}
			if err != nil {
				return fmt.Errorf("自动检测尚未找到程序，已保留原指定路径；请先按官方指引安装，或继续使用手动路径: %w", err)
			}
		}
	}
	store.mu.Lock()
	defer store.mu.Unlock()
	if store.pathStore == nil {
		return fmt.Errorf("应用设置存储不可用")
	}
	if err := store.pathStore.SetAppSetting("agent.path."+id, path); err != nil {
		return fmt.Errorf("保存程序路径: %w", err)
	}
	if id == dshAgentBackendID {
		store.dshCommand = path
	} else {
		store.codeBuddyPath = path
	}
	return nil
}

// DSHCommand returns the latest configured DSH path for the adapter and text executor.
func (store *AgentBackendService) DSHCommand() string {
	store.mu.RLock()
	defer store.mu.RUnlock()
	return store.dshCommand
}

// resolveBackendPath accepts either an executable or the vendor's installation
// directory. Search only known package layouts, never arbitrary recursive files.
func resolveBackendPath(id, path string) (string, error) {
	info, err := os.Stat(path)
	if err != nil {
		return "", fmt.Errorf("安装路径不可用: %w", err)
	}
	if !info.IsDir() {
		return path, regularCLI(path)
	}
	var candidates []string
	if id == dshAgentBackendID {
		candidates = []string{"dsh.cmd", "dsh.exe", "dsh", "bin/dsh.cmd", "bin/dsh", "cli/bin/dsh.cmd", "runtime/cli/bin/dsh.cmd", "resources/runtime/cli/bin/dsh.cmd", "Contents/Resources/runtime/cli/bin/dsh"}
	} else {
		candidates = []string{"codebuddy.exe", "codebuddy.cmd", "codebuddy", "bin/codebuddy.exe", "bin/codebuddy.cmd", "bin/codebuddy", "node_modules/@tencent-ai/codebuddy-code/bin/codebuddy", "@tencent-ai/codebuddy-code/bin/codebuddy"}
	}
	for _, relative := range candidates {
		entry := filepath.Join(path, filepath.FromSlash(relative))
		if regularCLI(entry) != nil {
			continue
		}
		if id == codeBuddyBackendID {
			resolved := codeBuddyEntry(entry, "指定目录")
			if resolved.err != nil {
				return "", resolved.err
			}
			if len(resolved.argv) == 3 {
				return resolved.argv[1], nil
			}
			return resolved.argv[0], nil
		}
		return entry, nil
	}
	if id == codeBuddyBackendID {
		return "", fmt.Errorf("所选目录未找到官方独立 CodeBuddy CLI；WorkBuddy 桌面安装目录中的精简 CLI 不支持此接入，请选择独立 CLI 安装目录")
	}
	return "", fmt.Errorf("所选目录未找到 DeepSeek Harness 启动器，请选择应用安装目录或 resources/runtime/cli/bin")
}

// BrowseDirectory opens the system chooser without changing the saved path.
func (store *AgentBackendService) BrowseDirectory(ctx context.Context, id string) (BackendPath, error) {
	if id != dshAgentBackendID && id != codeBuddyBackendID {
		return BackendPath{}, ErrUnknownAgentBackend
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	path, err := pathpicker.Directory(ctx)
	return BackendPath{Path: path}, err
}
