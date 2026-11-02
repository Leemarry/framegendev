package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

const (
	defaultAgentBackendID      = "codex"
	defaultAgentBackendCommand = "codex app-server"
	customAgentBackendID       = "custom"
	dshAgentBackendID          = "dsh"
	dshAgentBackendCommand     = "dsh-acp"
	codeBuddyBackendID         = "codebuddy"
	codeBuddyBackendCommand    = "codebuddy --acp"

	// ActiveBackendSettingKey is the app setting that remembers the chosen backend.
	ActiveBackendSettingKey = "agent.backend"
)

// ErrUnknownAgentBackend reports a switch request for a backend that is not configured.
var ErrUnknownAgentBackend = errors.New("unknown agent backend")

// utf8BOM is the byte order mark Windows tooling prepends to UTF-8 files.
var utf8BOM = []byte{0xEF, 0xBB, 0xBF}

// AgentBackend describes one configured ACP-compatible agent backend.
type AgentBackend struct {
	ID               string `json:"id"`
	Name             string `json:"name"`
	Command          string `json:"command"`
	Description      string `json:"description,omitempty"`
	GuideURL         string `json:"guideUrl,omitempty"`
	SetupHint        string `json:"setupHint,omitempty"`
	PathConfigurable bool   `json:"pathConfigurable,omitempty"`
	IsBuiltin        bool   `json:"isBuiltin,omitempty"`
}

// AgentBackendsPayload is returned by the configured agent backend API.
type AgentBackendsPayload struct {
	Backends []AgentBackend `json:"backends"`
	ActiveID string         `json:"activeId"`
}

// AgentBackendService keeps the configured ACP backends and active backend in memory.
type AgentBackendService struct {
	codexHealthCheck func(context.Context) AgentBackendHealth
	mu               sync.RWMutex
	backends         []AgentBackend
	activeID         string
	binDir           string
	persister        func(string) error

	// DeepSeek Harness location, mirrored from server config so the backend can
	// be self-checked with exactly the values handed to the adapter process.
	dshCommand    string
	dshProfile    string
	dshHome       string
	codeBuddyPath string
	pathStore     BackendPathStore
}

type agentManifest struct {
	ID           string   `json:"id"`
	Bin          string   `json:"bin"`
	Args         []string `json:"args"`
	Version      string   `json:"version"`
	CodexBin     string   `json:"codexBin,omitempty"`
	CodexVersion string   `json:"codexVersion,omitempty"`
}

// NewAgentBackendService creates an in-memory service for the configured ACP backend.
func NewAgentBackendService(initialCommand string) *AgentBackendService {
	return NewAgentBackendServiceWithBinDir(initialCommand, "", "")
}

// NewAgentBackendServiceWithBinDir creates a backend service with optional vendored binaries.
func NewAgentBackendServiceWithBinDir(initialCommand string, binDir string, activeBackendID string) *AgentBackendService {
	backends := builtinAgentBackends()
	activeID := defaultAgentBackendID
	command := normalizeAgentBackendCommand(initialCommand)
	if command == "codex-acp" {
		command = defaultAgentBackendCommand
	}
	if command != "" {
		for _, backend := range backends {
			if normalizeAgentBackendCommand(backend.Command) == command {
				activeID = backend.ID
				return newAgentBackendService(backends, activeID, binDir, activeBackendID)
			}
		}

		backends = append(backends, AgentBackend{
			ID:          customAgentBackendID,
			Name:        "Custom",
			Command:     command,
			Description: "通过 --acp-command 提供的自定义 ACP 后端。",
			IsBuiltin:   false,
		})
		activeID = customAgentBackendID
	}

	return newAgentBackendService(backends, activeID, binDir, activeBackendID)
}

// ListBackends returns a snapshot of configured backends and the active id.
func (store *AgentBackendService) ListBackends() AgentBackendsPayload {
	if store == nil {
		return AgentBackendsPayload{
			Backends: builtinAgentBackends(),
			ActiveID: defaultAgentBackendID,
		}
	}

	store.mu.RLock()
	defer store.mu.RUnlock()

	backends := make([]AgentBackend, len(store.backends))
	copy(backends, store.backends)
	activeID := store.activeID
	if activeID == "" {
		activeID = defaultAgentBackendID
	}
	return AgentBackendsPayload{
		Backends: backends,
		ActiveID: activeID,
	}
}

// ActiveBackendID returns the id of the backend currently in use.
func (store *AgentBackendService) ActiveBackendID() string {
	if store == nil {
		return defaultAgentBackendID
	}

	store.mu.RLock()
	defer store.mu.RUnlock()

	if store.activeID == "" {
		return defaultAgentBackendID
	}
	return store.activeID
}

// SetActivePersister installs the callback that remembers the active backend.
func (store *AgentBackendService) SetActivePersister(persist func(string) error) {
	if store == nil {
		return
	}
	store.mu.Lock()
	store.persister = persist
	store.mu.Unlock()
}

// SetActive switches the active backend and persists the choice.
func (store *AgentBackendService) SetActive(id string) error {
	if store == nil {
		return fmt.Errorf("%w: backend service is unavailable", ErrUnknownAgentBackend)
	}
	id = strings.TrimSpace(id)
	store.mu.Lock()
	defer store.mu.Unlock()
	known := false
	for _, backend := range store.backends {
		if backend.ID == id {
			known = true
			break
		}
	}
	if !known {
		return fmt.Errorf("%w: %s", ErrUnknownAgentBackend, id)
	}
	if store.persister != nil {
		if err := store.persister(id); err != nil {
			return fmt.Errorf("saving active agent backend %s: %w", id, err)
		}
	}
	store.activeID = id

	return nil
}

// RestoreActive applies a remembered backend id without persisting it again.
// An unknown id is reported but leaves the default backend in place.
func (store *AgentBackendService) RestoreActive(id string) error {
	if strings.TrimSpace(id) == "" {
		return nil
	}
	return store.switchActive(id)
}

func (store *AgentBackendService) switchActive(id string) error {
	id = strings.TrimSpace(id)
	if id == "" {
		return fmt.Errorf("%w: id is empty", ErrUnknownAgentBackend)
	}

	store.mu.Lock()
	defer store.mu.Unlock()
	for _, backend := range store.backends {
		if backend.ID == id {
			store.activeID = id
			return nil
		}
	}
	return fmt.Errorf("%w: %s", ErrUnknownAgentBackend, id)
}

// ActiveCommand returns the command for the active backend.
func (store *AgentBackendService) ActiveCommand() string {
	if store == nil {
		return defaultAgentBackendCommand
	}

	store.mu.RLock()
	defer store.mu.RUnlock()

	return store.activeCommandLocked()
}

// ActiveArgv returns the executable argv for the active backend.
func (store *AgentBackendService) ActiveArgv() []string {
	_, argv, _ := store.ActiveRuntime()
	return argv
}

// ActiveRuntime returns the backend identity and executable argv from one selection snapshot.
func (store *AgentBackendService) ActiveRuntime() (string, []string, error) {
	if store == nil {
		return defaultAgentBackendID, splitAgentBackendCommand(defaultAgentBackendCommand), nil
	}

	return store.Runtime(store.ActiveBackendID())
}

// Runtime resolves a particular backend without changing the user's active chat Agent.
func (store *AgentBackendService) Runtime(activeID string) (string, []string, error) {
	store.mu.RLock()
	binDir := store.binDir
	codeBuddyPath := store.codeBuddyPath
	command := ""
	for _, backend := range store.backends {
		if backend.ID == activeID {
			command = backend.Command
			break
		}
	}
	store.mu.RUnlock()
	if command == "" {
		return activeID, nil, fmt.Errorf("%w: %s", ErrUnknownAgentBackend, activeID)
	}

	if activeID == codeBuddyBackendID {
		resolved := resolveCodeBuddy(binDir, codeBuddyPath)
		return activeID, resolved.argv, resolved.err
	}
	if activeID == dshAgentBackendID {
		resolved := resolveDSHAdapter(binDir)
		return activeID, resolved.argv, resolved.err
	}
	if activeID != defaultAgentBackendID && strings.TrimSpace(binDir) != "" && strings.TrimSpace(activeID) != "" {
		if manifest, err := loadAgentManifest(binDir, activeID); err == nil {
			if argv := manifestArgv(binDir, activeID, manifest); len(argv) > 0 {
				return activeID, argv, nil
			}
		}
	}
	return activeID, splitAgentBackendCommand(command), nil
}

// SetCodeBuddyPath sets an optional explicit CodeBuddy CLI path. An empty path
// keeps automatic discovery enabled, which is the normal packaged-app mode.
func (store *AgentBackendService) SetCodeBuddyPath(path string) {
	if store == nil {
		return
	}
	store.mu.Lock()
	store.codeBuddyPath = strings.TrimSpace(path)
	store.mu.Unlock()
}

func (store *AgentBackendService) activeCommandLocked() string {
	for _, backend := range store.backends {
		if backend.ID == store.activeID {
			command := strings.TrimSpace(backend.Command)
			if command != "" {
				return command
			}
			break
		}
	}
	return defaultAgentBackendCommand
}

func builtinAgentBackends() []AgentBackend {
	return []AgentBackend{
		{
			ID:          defaultAgentBackendID,
			Name:        "Codex",
			Command:     defaultAgentBackendCommand,
			Description: "使用本机 Codex Agent，默认跟随本机配置。",
			IsBuiltin:   true,
		},
		{ID: "opencode", Name: "OpenCode", Command: "opencode acp", Description: "使用本平台配置的 API 供应商和模型运行 Agent。", GuideURL: "https://opencode.ai/docs/", IsBuiltin: true},
		{
			ID:               dshAgentBackendID,
			Name:             "DeepSeek Harness",
			Command:          dshAgentBackendCommand,
			Description:      "复用本机 DeepSeek Harness 的模型和凭据，无需保持桌面窗口打开。",
			GuideURL:         "https://www.deepseek.com/harness/",
			PathConfigurable: true,
			SetupHint:        "安装 DeepSeek Harness 并在 Models 页配置模型；自动检测未找到时选择其 resources/runtime/cli/bin/dsh.cmd。普通 DeepSeek 网页不是 Harness。",
			IsBuiltin:        true,
		},
		{
			ID:               codeBuddyBackendID,
			Name:             "CodeBuddy（WorkBuddy 同账号）",
			Command:          codeBuddyBackendCommand,
			Description:      "腾讯 CodeBuddy CLI Agent（需单独登录，可使用相同账号）。",
			GuideURL:         "https://www.codebuddy.cn/docs/cli/installation",
			PathConfigurable: true,
			SetupHint:        "优先按官方文档安装原生 CLI（无需 Node.js），在 CLI 中用同一账号登录一次；已登录后无需打开 WorkBuddy。npm 版本需 Node.js 18.20+。",
			IsBuiltin:        true,
		},
	}
}

func newAgentBackendService(backends []AgentBackend, activeID string, binDir string, requestedActiveID string) *AgentBackendService {
	requestedActiveID = strings.TrimSpace(requestedActiveID)
	if requestedActiveID != "" {
		for _, backend := range backends {
			if backend.ID == requestedActiveID {
				activeID = requestedActiveID
				break
			}
		}
	}

	return &AgentBackendService{
		backends: backends,
		activeID: activeID,
		binDir:   strings.TrimSpace(binDir),
	}
}

func loadAgentManifest(binDir string, id string) (agentManifest, error) {
	binDir = strings.TrimSpace(binDir)
	id = strings.TrimSpace(id)
	if binDir == "" {
		return agentManifest{}, fmt.Errorf("agent bin dir is empty")
	}
	if id == "" {
		return agentManifest{}, fmt.Errorf("agent id is empty")
	}

	path := filepath.Join(binDir, id, "agent.json")
	raw, err := os.ReadFile(path)
	if err != nil {
		return agentManifest{}, fmt.Errorf("reading agent manifest %s: %w", path, err)
	}
	// Windows 上用手写或脚本生成的 JSON 常带 UTF-8 BOM，encoding/json 不认，
	// 解析失败会让调用方静默退回裸命令名（如 "dsh-acp"），真实原因是
	// "executable file not found in %PATH%"。BOM 不是 manifest 的语义，先剥掉。
	raw = bytes.TrimPrefix(raw, utf8BOM)

	var manifest agentManifest
	if err := json.Unmarshal(raw, &manifest); err != nil {
		return agentManifest{}, fmt.Errorf("parsing agent manifest %s: %w", path, err)
	}
	manifest.ID = strings.TrimSpace(manifest.ID)
	manifest.Bin = strings.TrimSpace(manifest.Bin)
	manifest.Version = strings.TrimSpace(manifest.Version)
	manifest.CodexBin = strings.TrimSpace(manifest.CodexBin)
	manifest.CodexVersion = strings.TrimSpace(manifest.CodexVersion)
	for index := range manifest.Args {
		manifest.Args[index] = strings.TrimSpace(manifest.Args[index])
	}
	if manifest.ID != "" && manifest.ID != id {
		return agentManifest{}, fmt.Errorf("agent manifest %s has id %q, want %q", path, manifest.ID, id)
	}
	if manifest.Bin == "" {
		return agentManifest{}, fmt.Errorf("agent manifest %s has empty bin", path)
	}
	manifest.Bin, err = cleanAgentManifestPath(manifest.Bin)
	if err != nil {
		return agentManifest{}, fmt.Errorf("agent manifest %s bin: %w", path, err)
	}
	if manifest.CodexBin != "" {
		manifest.CodexBin, err = cleanAgentManifestPath(manifest.CodexBin)
		if err != nil {
			return agentManifest{}, fmt.Errorf("agent manifest %s codexBin: %w", path, err)
		}
	}
	return manifest, nil
}

func cleanAgentManifestPath(value string) (string, error) {
	cleaned := filepath.Clean(strings.TrimSpace(value))
	if cleaned == "" || cleaned == "." || filepath.IsAbs(cleaned) || cleaned == ".." || strings.HasPrefix(cleaned, ".."+string(filepath.Separator)) {
		return "", fmt.Errorf("must be a relative path inside the agent directory")
	}
	return cleaned, nil
}

func manifestArgv(binDir string, id string, manifest agentManifest) []string {
	bin := strings.TrimSpace(manifest.Bin)
	if bin == "" {
		return nil
	}

	argv := []string{filepath.Join(binDir, id, bin)}
	for _, arg := range manifest.Args {
		if arg != "" {
			argv = append(argv, arg)
		}
	}
	return argv
}

func normalizeAgentBackendCommand(command string) string {
	return strings.Join(strings.Fields(command), " ")
}

func splitAgentBackendCommand(command string) []string {
	parts := strings.Fields(command)
	if len(parts) == 0 {
		return []string{defaultAgentBackendCommand}
	}
	return parts
}
