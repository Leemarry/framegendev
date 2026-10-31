package settings

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/codexapp"
)

// ErrInvalidCodexRuntime identifies invalid user-supplied runtime settings.
var ErrInvalidCodexRuntime = errors.New("invalid Codex runtime settings")

const codexRuntimeSettingKey = "codex.runtime"

// CodexRuntimeSettings selects configuration ownership, independently of the Agent backend.
type CodexRuntimeSettings struct {
	Mode       string "json:\"mode\""
	Executable string "json:\"executable,omitempty\""
	Home       string "json:\"home,omitempty\""
}

// CodexRuntime is the single resolved source for native Codex consumers.
type CodexRuntime struct {
	Launch      codexapp.Launch
	Mode        string
	Source      string
	Fingerprint string
}

// CodexRuntimeStatus reports local protocol readiness, never model-call success.
type CodexRuntimeStatus struct {
	Settings      CodexRuntimeSettings "json:\"settings\""
	State         string               "json:\"state\""
	Stage         string               "json:\"stage\""
	Detail        string               "json:\"detail\""
	Executable    string               "json:\"executable,omitempty\""
	Home          string               "json:\"home,omitempty\""
	Source        string               "json:\"source,omitempty\""
	Version       string               "json:\"version,omitempty\""
	Model         string               "json:\"model,omitempty\""
	ModelVerified bool                 "json:\"modelVerified\""
}

// GetCodexRuntimeSettings defaults to native local configuration without modifying old channels.
func (s *Settings) GetCodexRuntimeSettings() (CodexRuntimeSettings, error) {
	result := CodexRuntimeSettings{Mode: "local"}
	if s.appSettings == nil {
		return result, nil
	}
	raw, found, err := s.appSettings.GetAppSetting(codexRuntimeSettingKey)
	if err != nil {
		return result, err
	}
	if !found {
		return result, nil
	}
	if err = json.Unmarshal([]byte(raw), &result); err != nil {
		return result, fmt.Errorf("读取 Codex 运行设置失败: %w", err)
	}
	if result.Mode != "local" && result.Mode != "managed" {
		return result, fmt.Errorf("未知 Codex 配置模式 %q", result.Mode)
	}
	return result, nil
}

// SaveCodexRuntimeSettings changes only the application's runtime selection.
func (s *Settings) SaveCodexRuntimeSettings(value CodexRuntimeSettings) (CodexRuntimeSettings, error) {
	if value.Mode != "local" && value.Mode != "managed" {
		return value, fmt.Errorf("%w: mode 必须是 local 或 managed", ErrInvalidCodexRuntime)
	}
	value.Executable = strings.TrimSpace(value.Executable)
	value.Home = strings.TrimSpace(value.Home)
	if strings.ContainsAny(value.Executable, "\r\n\"") {
		return value, fmt.Errorf("%w: 无效的程序路径", ErrInvalidCodexRuntime)
	}
	if value.Home != "" && !filepath.IsAbs(value.Home) {
		return value, fmt.Errorf("%w: 配置目录必须是绝对路径", ErrInvalidCodexRuntime)
	}
	if s.appSettings == nil {
		return value, fmt.Errorf("设置存储不可用")
	}
	raw, err := json.Marshal(value)
	if err != nil {
		return value, err
	}
	return value, s.appSettings.SetAppSetting(codexRuntimeSettingKey, string(raw))
}

// ConfigureNativeCodex wires managed-account operations without sharing local credentials.
func (s *Settings) ConfigureNativeCodex(workspace, relayURL string) {
	s.codexWorkspaceDir = workspace
	s.codexRelayBaseURL = relayURL
	home := filepath.Join(workspace, ".mediago-drama", "runtime", "agents", "codex", "official")
	s.codexAccount = NewCodexAccountManager("native")
	s.codexAccount.homePath = home
	s.codexAccount.newSession = func(ctx context.Context, _ string) (codexapp.Client, error) {
		selection, err := s.GetCodexRuntimeSettings()
		if err != nil {
			return nil, err
		}
		bin, _, err := codexapp.ResolveExecutable(selection.Executable)
		if err != nil {
			return nil, err
		}
		if err = os.MkdirAll(home, 0o700); err != nil {
			return nil, err
		}
		return codexapp.StartWithOptions(ctx, codexapp.Launch{Executable: bin, Home: home, Env: managedCodexEnv()})
	}
}

func managedCodexEnv() map[string]string {
	return map[string]string{"OPENAI_API_KEY": "", "OPENAI_BASE_URL": "", "CODEX_API_KEY": "", "MODEL_PROVIDER": ""}
}

// ResolveCodexRuntime resolves each new operation; local provider/auth configuration stays native.
func (s *Settings) ResolveCodexRuntime(ctx context.Context) (CodexRuntime, error) {
	selection, err := s.GetCodexRuntimeSettings()
	if err != nil {
		return CodexRuntime{}, err
	}
	bin, source, err := codexapp.ResolveExecutable(selection.Executable)
	if err != nil {
		return CodexRuntime{}, err
	}
	home, err := codexapp.Home(selection.Home)
	if err != nil {
		return CodexRuntime{}, err
	}
	result := CodexRuntime{Mode: selection.Mode, Source: source, Launch: codexapp.Launch{Executable: bin, Home: home}}
	if selection.Mode == "managed" {
		cfg, err := s.PrepareCodexRelayRuntimeConfig(ctx, s.codexWorkspaceDir, s.codexRelayBaseURL)
		if err != nil {
			return CodexRuntime{}, err
		}
		if cfg.CodexHome == "" {
			return CodexRuntime{}, fmt.Errorf("项目独立 Codex 目录不可用")
		}
		result.Launch.Home = cfg.CodexHome
		result.Launch.Env = managedCodexEnv()
		for k, v := range cfg.Env {
			if k != "CODEX_CONFIG" {
				result.Launch.Env[k] = v
			}
		}
	}
	hash := sha256.New()
	_, _ = hash.Write([]byte(result.Mode + "\x00" + bin + "\x00" + result.Launch.Home))
	// Fingerprints remain server-side and never include raw credentials in a response.
	for _, file := range []string{"config.toml", "auth.json"} {
		raw, err := os.ReadFile(filepath.Join(result.Launch.Home, file))
		if err != nil && !os.IsNotExist(err) {
			return CodexRuntime{}, fmt.Errorf("读取 Codex %s 失败: %w", file, err)
		}
		_, _ = hash.Write(raw)
	}
	result.Fingerprint = hex.EncodeToString(hash.Sum(nil))
	return result, nil
}

// InspectCodexRuntime checks the local program and protocol without submitting a model turn.
func (s *Settings) InspectCodexRuntime(ctx context.Context) CodexRuntimeStatus {
	selection, err := s.GetCodexRuntimeSettings()
	status := CodexRuntimeStatus{Settings: selection, State: "error", Stage: "configuration"}
	if err != nil {
		status.Detail = codexapp.SafeMessage(err.Error())
		return status
	}
	resolved, err := s.ResolveCodexRuntime(ctx)
	if err != nil {
		status.Stage = "resolve"
		status.Detail = codexapp.SafeMessage(err.Error())
		return status
	}
	status.Executable = resolved.Launch.Executable
	status.Home = resolved.Launch.Home
	status.Source = resolved.Source
	probe, cancel := context.WithTimeout(ctx, 18*time.Second)
	defer cancel()
	version, err := codexapp.Command(probe, status.Executable, "--version").Output()
	if err != nil {
		status.Stage = "start"
		status.Detail = codexapp.SafeMessage(err.Error())
		return status
	}
	status.Version = strings.TrimSpace(string(version))
	session, err := codexapp.StartWithOptions(probe, resolved.Launch)
	if err != nil {
		status.Stage = "initialize"
		status.Detail = codexapp.SafeMessage(err.Error())
		return status
	}
	defer session.Close()
	var config struct {
		Config struct {
			Model string "json:\"model\""
		} "json:\"config\""
	}
	if err = session.Call(probe, "config/read", map[string]any{"includeLayers": false}, &config); err != nil {
		status.Stage = "configuration"
		status.Detail = codexapp.SafeMessage(err.Error())
		return status
	}
	status.Model = config.Config.Model
	status.State = "ok"
	status.Stage = "ready"
	status.Detail = "Codex 程序、配置和协议连接正常；模型调用未验证。"
	return status
}
