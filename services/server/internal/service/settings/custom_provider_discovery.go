package settings

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/url"
	"reflect"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/custom"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
)

// CustomModelDiscovery describes a connection to inspect without saving it.
type CustomModelDiscovery struct {
	ProviderID string  `json:"providerId,omitempty"`
	Revision   string  `json:"revision,omitempty"`
	BaseURL    string  `json:"baseURL"`
	Protocol   string  `json:"protocol,omitempty"`
	APIKey     *string `json:"apiKey,omitempty"`
}

// DiscoveredCustomModel shares the portable model contract and legacy fields.
type DiscoveredCustomModel = custom.Model

var discoveryVideoNameHints = []string{"video", "kling", "veo", "sora", "seedance", "wan", "pixverse", "hailuo", "cvk", "vidu", "minimax-h3", "mm-h3"}

// discoveryImageNameHints 是判定图片模型的名字关键词。
//
// 中转平台习惯用 sd / sd2.5 前缀标 Stable Diffusion 系出图模型，这些模型的
// 上游 category 同样写成 "chat"，不认识就会整批混进文本模型列表。
var discoveryImageNameHints = []string{"image", "sd-", "sd2", "sd3", "stable-diffusion", "sdxl", "flux", "dall-e", "midjourney"}

// discoveryResolutionPattern 匹配名字里的分辨率标记，例如 480p / 720p / 1080p。
//
// 文本模型不会按分辨率命名，因此命中即说明产物是图像或视频。分不清二者时按图片
// 处理：宁可让它在图/视频列表里出现，也不要让它污染文本模型列表。
var discoveryResolutionPattern = regexp.MustCompile(`(?i)(?:^|[^a-z0-9])(?:360p|480p|540p|720p|1080p|1440p|2160p)(?:[^a-z0-9]|$)`)

func discoveryProtocol(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	switch value {
	case "responses", "openai/responses":
		return custom.Responses
	case "openai-chat":
		return custom.Chat
	default:
		return value
	}
}

func discoveryKind(value string) generation.Kind {
	switch discoveryProtocol(value) {
	case "text", "chat", "llm", "completion", "completions", "chat.completions", "chat/completions", custom.Chat, custom.Responses, custom.Anthropic:
		return generation.KindText
	case "image", "images", "image-generation", "images/generations", "images/edits", custom.Images:
		return generation.KindImage
	case "video", "videos", "video-generation", "videos/generations", custom.Videos:
		return generation.KindVideo
	case "audio", "audios", "speech", "tts", "audio/speech", custom.Audios:
		return generation.KindAudio
	}
	return ""
}

// discoveryWeakTextSignals 是上游用来标「走 chat 接口」而不是「输出文本」的取值。
//
// 聚合网关常把出图、出片的模型也挂在 /v1/chat/completions 下，于是 category 与
// capabilities 都写成 "chat"/"text"。这类值只能证明调用协议，不能证明产物类型，
// 所以不能让它抢先锁定结论，否则名字兜底永远轮不到。
// 证据见 docs/dev/custom-provider-video-import.md 的 token6688 实测列表。
var discoveryWeakTextSignals = map[string]bool{
	"chat":        true,
	"text":        true,
	"completion":  true,
	"completions": true,
	"llm":         true,
}

// classifyDiscoveredKind 把上游模型的类别线索收敛成一个 generation.Kind。
//
// 判定顺序：强 media 信号 → 名字兜底 → 弱文本信号 → 未知。
// 强信号指 image/video/audio 这类明确描述产物的取值，任何一个命中即返回；
// "chat"/"text" 是弱信号，放到名字兜底之后，避免把已知道是视频的模型判成文本。
func classifyDiscoveredKind(id, category string, capabilities, supportedEndpointTypes []string, groupName string) generation.Kind {
	// 第一轮只认强信号，顺序固定为 category → capabilities → endpoint → group，
	// 避免同一模型因字段先后不同得到不同结论。group_name 放最后：它是平台分组名，
	// 常被复用成 "image"/"audio" 这样的容器分类，可信度低于逐模型的字段。
	strong := make([]string, 0, 1+len(capabilities)+len(supportedEndpointTypes)+1)
	strong = append(strong, category)
	strong = append(strong, capabilities...)
	strong = append(strong, supportedEndpointTypes...)
	strong = append(strong, groupName)
	for _, value := range strong {
		kind := discoveryKind(value)
		if kind == "" || kind == generation.KindText {
			continue
		}
		return kind
	}

	lower := strings.ToLower(id)
	for _, hint := range discoveryVideoNameHints {
		if strings.Contains(lower, hint) {
			return generation.KindVideo
		}
	}
	for _, hint := range discoveryImageNameHints {
		if strings.Contains(lower, hint) {
			return generation.KindImage
		}
	}
	// 分辨率标记说明是图像/视频产物；分不清就按图片，别让它进文本列表。
	if discoveryResolutionPattern.MatchString(lower) {
		return generation.KindImage
	}
	if strings.Contains(lower, "audio") || strings.Contains(lower, "speech") {
		return generation.KindAudio
	}

	// 名字没有结论，这时弱文本信号才算证据：它至少说明这是个可对话的模型。
	for _, value := range strong {
		if discoveryWeakTextSignals[strings.ToLower(strings.TrimSpace(value))] {
			return generation.KindText
		}
		if kind := discoveryKind(value); kind == generation.KindText {
			return generation.KindText
		}
	}
	for _, word := range strings.FieldsFunc(lower, func(r rune) bool { return r < 'a' || r > 'z' }) {
		switch word {
		case "gpt", "codex", "claude", "deepseek", "qwen", "llama", "gemini", "mistral", "chat", "text", "language":
			return generation.KindText
		case "suno":
			return generation.KindAudio
		}
	}
	return generation.Kind("unknown")
}

type discoveryDuration struct {
	Min  int `json:"min"`
	Max  int `json:"max"`
	Step int `json:"step"`
}

func discoveryDurations(duration *discoveryDuration) []string {
	if duration == nil || duration.Min <= 0 || duration.Max < duration.Min || duration.Step <= 0 {
		return nil
	}
	var result []string
	for value := duration.Min; value <= duration.Max && len(result) < 200; value += duration.Step {
		result = append(result, strconv.Itoa(value))
	}
	return result
}

func cleanDiscoveryValues(values []string) []string {
	var result []string
	seen := map[string]bool{}
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value != "" && !seen[value] {
			result = append(result, value)
			seen[value] = true
		}
	}
	return result
}

func discoveryValues(value any) []string {
	switch item := value.(type) {
	case string:
		return cleanDiscoveryValues(strings.FieldsFunc(item, func(r rune) bool { return r == ',' || r == ';' || r == '|' || r == '\n' }))
	case json.Number:
		return []string{string(item)}
	case float64:
		return []string{strconv.FormatFloat(item, 'f', -1, 64)}
	case []any:
		var result []string
		for _, entry := range item {
			result = append(result, discoveryValues(entry)...)
		}
		return cleanDiscoveryValues(result)
	case map[string]any:
		if values, ok := item["enum"]; ok {
			return discoveryValues(values)
		}
		if values, ok := item["values"]; ok {
			return discoveryValues(values)
		}
		minimum, maximum := discoveryInt(item["min"]), discoveryInt(item["max"])
		step := discoveryInt(item["step"])
		if step == 0 {
			step = 1
		}
		return discoveryDurations(&discoveryDuration{Min: minimum, Max: maximum, Step: step})
	}
	return nil
}

func discoveryInt(value any) int {
	values := discoveryValues(value)
	if len(values) == 0 {
		return 0
	}
	result, _ := strconv.Atoi(values[0])
	return result
}
func discoveryString(value any) string {
	if s, ok := value.(string); ok {
		return strings.TrimSpace(s)
	}
	return ""
}
func discoveryFirst(source map[string]any, names ...string) any {
	for _, name := range names {
		if value, ok := source[name]; ok {
			return value
		}
	}
	return nil
}

func discoveredModel(raw map[string]any, fallbackProtocol string) custom.Model {
	id := discoveryString(discoveryFirst(raw, "id", "model", "name"))
	name := discoveryString(discoveryFirst(raw, "display_name", "displayName", "name"))
	if name == "" {
		name = id
	}
	category := discoveryValues(raw["category"])
	categoryValue := ""
	if len(category) > 0 {
		categoryValue = category[0]
	}
	declared, _ := raw["capabilities"].(map[string]any)
	signals := discoveryValues(raw["capabilities"])
	if declared != nil {
		signals = discoveryValues(discoveryFirst(declared, "output", "outputs", "output_modalities"))
	}
	endpoints := discoveryValues(raw["supported_endpoint_types"])
	group := discoveryString(raw["group_name"])
	kind := classifyDiscoveredKind(id+" "+name+" "+discoveryString(raw["description"]), categoryValue, signals, endpoints, group)
	caps := &custom.Capabilities{Input: discoveryValues(discoveryFirst(declared, "input", "inputs", "input_modalities")), Operations: discoveryValues(discoveryFirst(declared, "operations", "tasks"))}
	caps.Unknown = len(category) == 0 && len(signals) == 0 && len(endpoints) == 0 && group == ""
	for _, value := range signals {
		if output := discoveryKind(value); output != "" {
			caps.Output = append(caps.Output, output)
		}
	}
	if categoryValue != "" && discoveryKind(categoryValue) != "" || len(caps.Output) == 0 {
		caps.Output = []generation.Kind{kind}
	}
	if len(caps.Input) == 0 {
		caps.Input = discoveryValues(discoveryFirst(raw, "input_modalities", "input"))
	}
	if kind == generation.KindText && declared == nil {
		for _, signal := range signals {
			switch strings.ToLower(signal) {
			case "vision", "image", "image-input", "image_input":
				caps.Input = append(caps.Input, "image")
			case "audio-input", "audio_input":
				caps.Input = append(caps.Input, "audio")
			case "video-input", "video_input":
				caps.Input = append(caps.Input, "video")
			}
		}
		caps.Input = cleanDiscoveryValues(caps.Input)
	}
	if len(caps.Operations) == 0 {
		caps.Operations = discoveryValues(raw["operations"])
	}
	params, _ := declared["params"].(map[string]any)
	option := func(names ...string) []string {
		if value := discoveryFirst(params, names...); value != nil {
			return discoveryValues(value)
		}
		return discoveryValues(discoveryFirst(raw, names...))
	}
	caps.Params = custom.CapabilityParams{Durations: option("durations", "supported_duration", "supported_durations"), Ratios: option("ratios", "supported_ratios", "aspect_ratios"), Resolutions: option("resolutions", "supported_resolutions"), Qualities: option("qualities", "supported_qualities"), Sizes: option("sizes", "supported_sizes")}
	maximum := discoveryFirst(params, "maxReferenceImages", "max_reference_images")
	if maximum == nil {
		maximum = discoveryFirst(raw, "maxReferenceImages", "max_reference_images")
	}
	if maximum != nil {
		value := discoveryInt(maximum)
		if value >= 0 {
			caps.Params.MaxReferenceImages = &value
		}
	}
	protocol := custom.Chat
	switch kind {
	case generation.KindImage:
		protocol = custom.Images
	case generation.KindVideo:
		protocol = custom.Videos
	case generation.KindAudio:
		protocol = custom.Audios
	case generation.KindText:
		if fallbackProtocol == custom.Anthropic || fallbackProtocol == custom.Responses {
			protocol = fallbackProtocol
		}
	case generation.Kind("unknown"):
		protocol = ""
	}
	for _, endpoint := range endpoints {
		endpoint = discoveryProtocol(endpoint)
		if discoveryKind(endpoint) == kind && isSupportedProtocol(endpoint) {
			protocol = endpoint
			break
		}
	}
	model := custom.Model{ID: id, Name: name, Kind: kind, Protocol: protocol, ProtocolGroup: string(kind), Capabilities: caps, Metadata: raw, Generation: kind != generation.KindText}
	if kind == generation.Kind("unknown") {
		model.ProtocolGroup = ""
	}
	if protocol == custom.Anthropic || protocol == custom.Responses {
		model.ProtocolOverride = protocol
	}
	if kind == generation.KindText {
		model.Streaming = true
		model.Tools = true
	}
	if value, ok := raw["streaming"].(bool); ok {
		model.Streaming = value
	}
	if value, ok := raw["tools"].(bool); ok {
		model.Tools = value
	}
	model.ContextWindow = discoveryInt(discoveryFirst(raw, "context_window", "context_length", "contextWindow"))
	model.MaxOutputTokens = discoveryInt(discoveryFirst(raw, "max_output_tokens", "maxOutputTokens"))
	return (custom.Definition{Models: []custom.Model{model}}).NormalizeModel(model)
}

// DiscoverCustomModels preserves the original list-only API for existing callers.
func (service *Settings) DiscoverCustomModels(ctx context.Context, input CustomModelDiscovery) ([]DiscoveredCustomModel, error) {
	models, _, err := service.DiscoverCustomModelsWithRoot(ctx, input)
	return models, err
}

// DiscoverCustomModelsWithRoot returns the verified API root that served /models.
func (service *Settings) DiscoverCustomModelsWithRoot(ctx context.Context, input CustomModelDiscovery) ([]DiscoveredCustomModel, string, error) {
	if err := custom.ValidateURL(input.BaseURL); err != nil {
		return nil, "", err
	}
	if input.Protocol == "" || input.Protocol == "openai-chat" {
		input.Protocol = custom.Chat
	}
	if !isSupportedProtocol(input.Protocol) {
		return nil, "", fmt.Errorf("%w: 不支持的协议", custom.ErrInvalid)
	}
	key := ""
	var auth *custom.AuthConfig
	if input.ProviderID != "" {
		item, _, err := service.customProviderRecord(input.ProviderID)
		if err != nil {
			return nil, "", err
		}
		if input.Revision != item.Revision {
			return nil, "", domain.ErrSettingsRevisionConflict
		}
		auth = item.Definition.Auth
		if input.APIKey == nil && strings.TrimRight(input.BaseURL, "/") != strings.TrimRight(item.Definition.BaseURL, "/") {
			return nil, "", fmt.Errorf("%w: 更改地址后请重新填写密钥再获取模型", custom.ErrInvalid)
		}
		key, _, err = service.apiKeys.Get(custom.KeyName(input.ProviderID))
		if err != nil {
			return nil, "", err
		}
	}
	if input.APIKey != nil {
		key = strings.TrimSpace(*input.APIKey)
	}
	if (key == "" && (auth == nil || auth.Type != "none")) || strings.ContainsAny(key, "\r\n") {
		return nil, "", ErrAPIKeyRequired
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	baseURL := strings.TrimRight(input.BaseURL, "/")
	roots := []string{baseURL}
	parsed, _ := url.Parse(baseURL)
	if parsed.Path == "" || parsed.Path == "/" {
		roots = append(roots, baseURL+"/v1", baseURL+"/api/v1")
	}
	var selected []DiscoveredCustomModel
	selectedRoot := ""
	for _, root := range roots {
		models, err := discoverCustomModelsAtRoot(ctx, root, input.Protocol, key, auth)
		if err != nil {
			if len(roots) == 1 {
				return nil, "", err
			}
			continue
		}
		if len(models) == 0 {
			continue
		}
		if selectedRoot != "" && !reflect.DeepEqual(selected, models) {
			return nil, "", fmt.Errorf("多个同源 /models 返回不同列表，请明确填写 API 根地址")
		}
		if selectedRoot == "" {
			selected, selectedRoot = models, root
		}
	}
	if selectedRoot == "" {
		return nil, "", fmt.Errorf("未找到有效 /models；请填写 API 根地址或根据接口文档导入配置")
	}
	return selected, selectedRoot, nil
}

func discoverCustomModelsAtRoot(ctx context.Context, baseURL, protocol, key string, auth *custom.AuthConfig) ([]DiscoveredCustomModel, error) {
	result := []DiscoveredCustomModel{}
	seen := map[string]bool{}
	visited := map[string]bool{}
	path := "/models"
	for page := 0; page < 100; page++ {
		if visited[path] {
			return nil, fmt.Errorf("模型列表分页游标无效")
		}
		visited[path] = true
		resp, err := custom.Request(ctx, nil, baseURL, path, protocol, key, "", nil, auth)
		if err != nil {
			return nil, err
		}
		var payload any
		decoder := json.NewDecoder(io.LimitReader(resp.Body, 16<<20))
		decoder.UseNumber()
		err = decoder.Decode(&payload)
		_ = resp.Body.Close()
		if err != nil {
			return nil, fmt.Errorf("模型列表未返回有效 JSON，请检查 API 根路径（例如 /v1），或导入配置")
		}
		envelope, _ := payload.(map[string]any)
		entries, ok := payload.([]any)
		if !ok {
			entries, ok = discoveryFirst(envelope, "data", "models", "items").([]any)
		}
		if !ok {
			return nil, fmt.Errorf("模型列表格式无效，请检查 API 根路径（例如 /v1），或导入配置")
		}
		for _, entry := range entries {
			raw, ok := entry.(map[string]any)
			if !ok {
				if id, valid := entry.(string); valid {
					raw = map[string]any{"id": id}
				} else {
					continue
				}
			}
			raw, _ = custom.SanitizeMetadata(raw, key).(map[string]any)
			model := discoveredModel(raw, protocol)
			if model.ID == "" || seen[model.ID] {
				continue
			}
			seen[model.ID] = true
			result = append(result, model)
		}
		next, err := discoveryNextPath(envelope, baseURL, page+1)
		if err != nil {
			return nil, err
		}
		if next == "" {
			return result, nil
		}
		path = next
	}
	return nil, fmt.Errorf("模型列表分页过多，可导入配置")
}

func discoveryNextPath(payload map[string]any, baseURL string, page int) (string, error) {
	if next := discoveryString(discoveryFirst(payload, "next", "next_url")); next != "" {
		if strings.HasPrefix(next, "?") {
			return "/models" + next, nil
		}
		if strings.HasPrefix(next, "/") || strings.Contains(next, "://") {
			base, _ := url.Parse(strings.TrimRight(baseURL, "/") + "/")
			target, err := url.Parse(next)
			if err != nil {
				return "", fmt.Errorf("模型列表分页地址无效")
			}
			target = base.ResolveReference(target)
			prefix := strings.TrimRight(base.Path, "/")
			if target.Scheme != base.Scheme || target.Host != base.Host || target.User != nil || !strings.HasPrefix(target.Path, prefix+"/") {
				return "", fmt.Errorf("模型列表分页不能更改 API 地址")
			}
			return strings.TrimPrefix(target.RequestURI(), prefix), nil
		}
		return "/models?cursor=" + url.QueryEscape(next), nil
	}
	if next := discoveryString(payload["next_cursor"]); next != "" {
		return "/models?cursor=" + url.QueryEscape(next), nil
	}
	if next := discoveryInt(payload["next_page"]); next > page {
		return "/models?page=" + strconv.Itoa(next), nil
	}
	more, _ := payload["has_more"].(bool)
	if !more {
		return "", nil
	}
	if cursor := discoveryString(payload["last_id"]); cursor != "" {
		return "/models?after_id=" + url.QueryEscape(cursor), nil
	}
	return "", fmt.Errorf("模型列表分页游标无效")
}

func isSupportedProtocol(protocol string) bool {
	for _, value := range custom.ProtocolValues {
		if value == protocol {
			return true
		}
	}
	return false
}
