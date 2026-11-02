package config

import (
	"fmt"
	"os"
	"strings"

	"gopkg.in/yaml.v3"
)

// ServerConfig contains local HTTP server configuration loaded from YAML.
type ServerConfig struct {
	Host           string            `yaml:"host"`
	Port           int               `yaml:"port"`
	LogPath        string            `yaml:"log_path"`
	LogLevel       string            `yaml:"log_level"`
	WorkspaceDir   string            `yaml:"workspace_dir"`
	ACPCommand     string            `yaml:"acp_command"`
	ModelPlatforms []string          `yaml:"model_platforms"`
	GenerationCLIs []string          `yaml:"generation_clis"`
	MediagoBaseURL string            `yaml:"mediago_base_url"`
	Agent          AgentConfig       `yaml:"agent"`
	DSH            DSHConfig         `yaml:"dsh"`
	FFmpeg         FFmpegConfig      `yaml:"ffmpeg"`
	Jimeng         JimengConfig      `yaml:"jimeng"`
	LibTV          LocalCLIConfig    `yaml:"libtv"`
	Pippit         LocalCLIConfig    `yaml:"pippit"`
	Billing        BillingConfig     `yaml:"billing"`
	Prompt         PromptConfig      `yaml:"prompt"`
	Upscale        UpscaleConfig     `yaml:"upscale"`
	InternalAPI    InternalAPIConfig `yaml:"internal_api"`
	DocumentMCP    DocumentMCPConfig `yaml:"document_mcp"`
}

// AgentConfig contains ACP agent binary selection and vendored bin settings.
type AgentConfig struct {
	ID            string `yaml:"id"`
	BinDir        string `yaml:"bin_dir"`
	CodeBuddyPath string `yaml:"codebuddy_path"`
}

// DSHConfig contains the DeepSeek Harness launcher used by the dsh agent backend.
type DSHConfig struct {
	Path    string `yaml:"path"`
	Profile string `yaml:"profile"`
	Home    string `yaml:"home"`
}

// FFmpegConfig contains ffmpeg binary selection and vendored bin settings.
type FFmpegConfig struct {
	Path   string `yaml:"path"`
	BinDir string `yaml:"bin_dir"`
}

// JimengConfig contains Dreamina/Jimeng CLI binary selection and vendored bin settings.
type JimengConfig struct {
	Path   string `yaml:"path"`
	BinDir string `yaml:"bin_dir"`
}

// LocalCLIConfig contains a local generation CLI binary selection.
type LocalCLIConfig struct {
	Path      string `yaml:"path"`
	BinDir    string `yaml:"bin_dir"`
	ProjectID string `yaml:"project_id"`
}

// PromptConfig contains system prompt rendering configuration.
type PromptConfig struct {
	MaxSectionChars     int    `yaml:"max_section_chars"`
	InstructionDelivery string `yaml:"instruction_delivery"`
}

// BillingConfig contains billing and pricing configuration.
type BillingConfig struct {
	PriceOverlayPath string `yaml:"price_overlay_path"`
}

// UpscaleConfig 描述画布「超分」工具调用的独立微服务。
//
// 服务地址只在这里配置一处，节点只保存放大倍数与精度等参数，
// 换机器或换端口不需要改每张画布。默认值面向 8G 显存：
// 视频走 FlashVSR，图片走 Real-ESRGAN（写实）或 Anime（线稿）。
type UpscaleConfig struct {
	Enabled           bool   `yaml:"enabled"`
	BaseURL           string `yaml:"base_url"`
	Provider          string `yaml:"provider"`
	VideoModel        string `yaml:"video_model"`
	ImageModel        string `yaml:"image_model"`
	Dtype             string `yaml:"dtype"`
	Scale             int    `yaml:"scale"`
	LocalRange        int    `yaml:"local_range"`
	RequestTimeoutSec int    `yaml:"request_timeout_seconds"`
	JobTimeoutSec     int    `yaml:"job_timeout_seconds"`
}

// DocumentMCPConfig contains stdio document MCP runtime configuration loaded
// from YAML before environment overrides are applied.
type DocumentMCPConfig struct {
	SessionID        string `yaml:"session_id"`
	RunID            string `yaml:"run_id"`
	BridgeURL        string `yaml:"bridge_url"`
	BridgeToken      string `yaml:"bridge_token"`
	RolePersona      string `yaml:"role_persona"`
	AgentTag         string `yaml:"agent_tag"`
	ActiveDocumentID string `yaml:"active_document_id"`
	SelectionText    string `yaml:"selection_text"`
}

// Load reads a YAML server configuration file over the built-in defaults.
func Load(path string) (ServerConfig, error) {
	config := defaults()
	path = strings.TrimSpace(path)
	if path == "" {
		return config, nil
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return config, fmt.Errorf("reading config %s: %w", path, err)
	}
	if err := yaml.Unmarshal(raw, &config); err != nil {
		return config, fmt.Errorf("parsing config %s: %w", path, err)
	}
	return normalize(config), nil
}

func defaults() ServerConfig {
	return ServerConfig{
		Host:           "127.0.0.1",
		Port:           8080,
		GenerationCLIs: []string{"dreamina"},
		Prompt: PromptConfig{
			MaxSectionChars:     12000,
			InstructionDelivery: "native",
		},
		Upscale: UpscaleConfig{
			Enabled:    true,
			BaseURL:    "http://127.0.0.1:8010",
			Provider:   "local",
			VideoModel: "flashvsr",
			// 写实角色（本项目的漫剧风格）用通用照片模型；线稿/二次元立绘才用
			// realesrgan-anime。实测 anime 模型会把毛孔、睫毛、眼神光抹成色块，
			// 见 docs/parity/UPSCALE.md §11。
			ImageModel:        "realesrgan",
			Dtype:             "fp8",
			Scale:             2,
			LocalRange:        11,
			RequestTimeoutSec: 30,
			// 真实 720P 素材 97 帧就要 56 分钟，900 秒会把正常任务判成超时。
			JobTimeoutSec: 7200,
		},
	}
}

func normalize(config ServerConfig) ServerConfig {
	defaults := defaults()
	config.Host = strings.TrimSpace(config.Host)
	if config.Host == "" {
		config.Host = defaults.Host
	}
	config.LogPath = strings.TrimSpace(config.LogPath)
	config.LogLevel = strings.TrimSpace(config.LogLevel)
	config.WorkspaceDir = strings.TrimSpace(config.WorkspaceDir)
	config.ACPCommand = strings.TrimSpace(config.ACPCommand)
	config.ModelPlatforms = normalizeStringList(config.ModelPlatforms)
	config.GenerationCLIs = normalizeStringList(config.GenerationCLIs)
	config.MediagoBaseURL = strings.TrimRight(strings.TrimSpace(config.MediagoBaseURL), "/")
	config.Agent = normalizeAgentConfig(config.Agent)
	config.FFmpeg = normalizeFFmpegConfig(config.FFmpeg)
	config.Jimeng = normalizeJimengConfig(config.Jimeng)
	config.LibTV = normalizeLocalCLIConfig(config.LibTV)
	config.Pippit = normalizeLocalCLIConfig(config.Pippit)
	config.Billing = normalizeBillingConfig(config.Billing)
	config.Upscale = normalizeUpscaleConfig(config.Upscale)
	config.InternalAPI = normalizeInternalAPIConfig(config.InternalAPI)
	config.DocumentMCP = normalizeDocumentMCPConfig(config.DocumentMCP)
	if config.Prompt.MaxSectionChars <= 0 {
		config.Prompt.MaxSectionChars = defaults.Prompt.MaxSectionChars
	}
	config.Prompt.InstructionDelivery = strings.ToLower(strings.TrimSpace(config.Prompt.InstructionDelivery))
	if config.Prompt.InstructionDelivery != "native" && config.Prompt.InstructionDelivery != "inline" {
		config.Prompt.InstructionDelivery = defaults.Prompt.InstructionDelivery
	}
	return config
}

func normalizeAgentConfig(config AgentConfig) AgentConfig {
	config.ID = strings.TrimSpace(config.ID)
	config.BinDir = strings.TrimSpace(config.BinDir)
	config.CodeBuddyPath = strings.TrimSpace(config.CodeBuddyPath)
	return config
}

func normalizeFFmpegConfig(config FFmpegConfig) FFmpegConfig {
	config.Path = strings.TrimSpace(config.Path)
	config.BinDir = strings.TrimSpace(config.BinDir)
	return config
}

func normalizeJimengConfig(config JimengConfig) JimengConfig {
	config.Path = strings.TrimSpace(config.Path)
	config.BinDir = strings.TrimSpace(config.BinDir)
	return config
}

func normalizeLocalCLIConfig(config LocalCLIConfig) LocalCLIConfig {
	config.Path = strings.TrimSpace(config.Path)
	config.BinDir = strings.TrimSpace(config.BinDir)
	config.ProjectID = strings.TrimSpace(config.ProjectID)
	return config
}

func normalizeBillingConfig(config BillingConfig) BillingConfig {
	config.PriceOverlayPath = strings.TrimSpace(config.PriceOverlayPath)
	return config
}

func normalizeUpscaleConfig(config UpscaleConfig) UpscaleConfig {
	defaults := defaults().Upscale
	config.BaseURL = strings.TrimRight(strings.TrimSpace(config.BaseURL), "/")
	if config.BaseURL == "" {
		config.BaseURL = defaults.BaseURL
	}
	config.Provider = strings.ToLower(strings.TrimSpace(config.Provider))
	if config.Provider != "local" && config.Provider != "cloud" {
		config.Provider = defaults.Provider
	}
	config.VideoModel = strings.TrimSpace(config.VideoModel)
	if config.VideoModel == "" {
		config.VideoModel = defaults.VideoModel
	}
	config.ImageModel = strings.TrimSpace(config.ImageModel)
	if config.ImageModel == "" {
		config.ImageModel = defaults.ImageModel
	}
	config.Dtype = strings.ToLower(strings.TrimSpace(config.Dtype))
	if config.Dtype != "fp8" && config.Dtype != "bf16" {
		config.Dtype = defaults.Dtype
	}
	if config.Scale != 2 && config.Scale != 4 {
		config.Scale = defaults.Scale
	}
	if config.LocalRange <= 0 || config.LocalRange > 31 {
		config.LocalRange = defaults.LocalRange
	}
	if config.RequestTimeoutSec <= 0 {
		config.RequestTimeoutSec = defaults.RequestTimeoutSec
	}
	if config.JobTimeoutSec <= 0 {
		config.JobTimeoutSec = defaults.JobTimeoutSec
	}
	return config
}

func normalizeInternalAPIConfig(config InternalAPIConfig) InternalAPIConfig {
	config.URL = strings.TrimSpace(config.URL)
	config.Token = strings.TrimSpace(config.Token)
	return config
}

func normalizeDocumentMCPConfig(config DocumentMCPConfig) DocumentMCPConfig {
	config.SessionID = strings.TrimSpace(config.SessionID)
	config.RunID = strings.TrimSpace(config.RunID)
	config.BridgeURL = strings.TrimSpace(config.BridgeURL)
	config.BridgeToken = strings.TrimSpace(config.BridgeToken)
	config.RolePersona = strings.TrimSpace(config.RolePersona)
	config.AgentTag = strings.TrimSpace(config.AgentTag)
	config.ActiveDocumentID = strings.TrimSpace(config.ActiveDocumentID)
	config.SelectionText = strings.TrimSpace(config.SelectionText)
	return config
}

func normalizeStringList(values []string) []string {
	if values == nil {
		return nil
	}
	result := make([]string, 0, len(values))
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value != "" {
			result = append(result, value)
		}
	}
	return result
}
