package custom

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/internal/adapterutil"
)

// AsyncMediaProvider executes one asynchronous media-task definition snapshot.
// It serves both async protocols: the wire shape is identical, only the asset the
// task produces differs, and that comes from Model.Kind.
type AsyncMediaProvider struct {
	Definition Definition
	Model      Model
	APIKey     string
	Client     *http.Client
}

// Name returns the custom provider identity.
func (p *AsyncMediaProvider) Name() string { return p.Definition.ProviderID() }

// Endpoint layout of the video family, the one shape with a de-facto convention.
// Audio relays have no such convention, so an audio definition must declare its own
// endpoints instead of inheriting a default that probably does not exist.
const (
	defaultVideoSubmitPath  = "/videos"
	defaultVideoPollPath    = "/videos/{id}"
	defaultVideoContentPath = "/videos/{id}/content"
	mediaContentLimit       = 512 << 20
)

// Relays disagree about field names far more than about semantics, so each
// lookup walks a list and takes the first hit. A miss falls through instead of
// failing, which keeps one tolerant decoder serving every layout.
var (
	taskIDKeys      = []string{"id", "task_id", "video_id", "audio_id", "taskId", "generation_id"}
	taskStatusKeys  = []string{"status", "state", "task_status"}
	taskFailureKeys = []string{"error", "message", "reason", "failure_reason", "error_message"}
	assetURLPaths   = []string{
		"url", "file", "download_url", "video_url", "audio_url", "output_url", "result_url",
		"metadata.url", "metadata.download_url",
		"result.url", "result.metadata.url",
		"output.url", "output.download_url",
		"data.url", "data.download_url", "data.video_url", "data.audio_url", "data.output_url",
		"data.0.url", "data.0.video_url", "data.0.audio_url", "data.0.output_url",
		"unsigned_urls.0", "videos.0.url", "audios.0.url", "output.0.url", "task.result.url",
	}
)

// Generate submits one task and reports it as submitted, or completes straight
// away when the relay already returned an asset.
func (p *AsyncMediaProvider) Generate(ctx context.Context, request generation.Request) (generation.Response, error) {
	if strings.TrimSpace(request.Prompt) == "" {
		return generation.Response{}, generation.ErrMissingPrompt
	}
	if request.Model != "" && request.Model != p.Model.ID {
		return generation.Response{}, fmt.Errorf("请求模型与配置不一致")
	}
	payload, err := p.payload(request)
	if err != nil {
		return generation.Response{}, err
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return generation.Response{}, err
	}
	path := p.endpoint(p.Model.SubmitPath, defaultVideoSubmitPath, "")
	if path == "" {
		return generation.Response{}, fmt.Errorf("未配置%s提交路径", p.noun())
	}
	resp, err := Request(ctx, p.Client, p.Definition.BaseURL, path, p.Model.Protocol, p.APIKey, "application/json", bytes.NewReader(body))
	if err != nil {
		return generation.Response{}, err
	}
	defer resp.Body.Close()
	var result map[string]any
	if err := json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(&result); err != nil {
		return generation.Response{}, fmt.Errorf("%s接口返回了无效 JSON", p.noun())
	}
	if message := taskFailure(result); message != "" {
		return generation.Response{}, fmt.Errorf("%s接口错误: %s", p.noun(), SafeError(message, p.APIKey))
	}
	status := p.normalizeStatus(result)
	if asset := p.assetURL(result); asset != "" && status == "completed" {
		return generation.Response{Model: p.Model.ID, Status: "completed", Assets: []generation.Asset{{Kind: p.Model.Kind, URL: asset}}}, nil
	}
	taskID := adapterutil.FirstNonEmpty(lookupStrings(result, taskIDKeys)...)
	if taskID == "" {
		return generation.Response{}, fmt.Errorf("%s接口未返回任务 ID", p.noun())
	}
	// Normalization yields exactly these four values, so anything else is an
	// upstream string we do not understand: report it as accepted-but-unstarted
	// instead of passing it through and breaking the active-status handoff.
	switch status {
	case "completed", "failed", "running", "submitted":
	default:
		status = "submitted"
	}
	return generation.Response{
		ID:     adapterutil.JoinTaskID(taskPrefix(request), taskID),
		Status: status,
		Model:  p.Model.ID,
	}, nil
}

// Get performs one status query. A background poller drives the repetition, so
// this never blocks on the relay.
func (p *AsyncMediaProvider) Get(ctx context.Context, id string) (generation.Response, error) {
	_, taskID := adapterutil.SplitTaskID(strings.TrimSpace(id))
	if taskID == "" {
		return generation.Response{}, fmt.Errorf("任务 ID 无效")
	}
	path := p.endpoint(p.Model.PollPath, defaultVideoPollPath, taskID)
	if path == "" {
		return generation.Response{}, fmt.Errorf("未配置%s查询路径", p.noun())
	}
	resp, err := Request(ctx, p.Client, p.Definition.BaseURL, path, p.Model.Protocol, p.APIKey, "", nil)
	if err != nil {
		return generation.Response{}, err
	}
	defer resp.Body.Close()
	var result map[string]any
	if err := json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(&result); err != nil {
		return generation.Response{}, fmt.Errorf("任务状态返回了无效 JSON")
	}
	status := p.normalizeStatus(result)
	if status == "failed" {
		message := adapterutil.FirstNonEmpty(taskFailure(result), p.noun()+"生成失败")
		return generation.Response{}, fmt.Errorf("%s", SafeError(message, p.APIKey))
	}
	response := generation.Response{
		ID:     adapterutil.JoinTaskID("", taskID),
		Status: status,
		Model:  p.Model.ID,
	}
	if status != "completed" {
		return response, nil
	}
	if asset := p.assetURL(result); asset != "" {
		response.Assets = []generation.Asset{{Kind: p.Model.Kind, URL: asset}}
		return response, nil
	}
	// Relays that keep the bytes behind an authenticated endpoint return no URL
	// at all; fetch them here so the asset does not need a public link.
	if p.Model.ContentPath == "" {
		return generation.Response{}, fmt.Errorf("任务已完成但未返回可访问的%s地址，请配置下载路径", p.noun())
	}
	asset, err := p.download(ctx, taskID)
	if err != nil {
		return generation.Response{}, err
	}
	response.Assets = []generation.Asset{asset}
	return response, nil
}

func (p *AsyncMediaProvider) download(ctx context.Context, taskID string) (generation.Asset, error) {
	path := p.endpoint(p.Model.ContentPath, defaultVideoContentPath, taskID)
	resp, err := Request(ctx, p.Client, p.Definition.BaseURL, path, p.Model.Protocol, p.APIKey, "", nil)
	if err != nil {
		return generation.Asset{}, fmt.Errorf("下载%s失败: %w", p.noun(), err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, mediaContentLimit))
	if err != nil {
		return generation.Asset{}, fmt.Errorf("读取%s失败: %w", p.noun(), err)
	}
	if len(data) == 0 {
		return generation.Asset{}, fmt.Errorf("%s内容为空", p.noun())
	}
	return generation.Asset{Kind: p.Model.Kind, Base64: base64.StdEncoding.EncodeToString(data), MIMEType: p.mimeType(resp.Header.Get("Content-Type"))}, nil
}

func (p *AsyncMediaProvider) payload(request generation.Request) (map[string]any, error) {
	var err error
	request, err = prepareModelRequest(p.Definition, p.Model, request)
	if err != nil {
		return nil, err
	}
	wire := p.Model.wire()
	payload := map[string]any{
		fieldOr(wire.ModelField, "model"):   p.Model.ID,
		fieldOr(wire.PromptField, "prompt"): request.Prompt,
	}
	if duration := adapterutil.ParamString(request.Params, "duration"); duration != "" {
		if value, err := strconv.Atoi(duration); err == nil && value > 0 {
			payload[fieldOr(wire.DurationField, "duration")] = value
		}
	}
	if ratio := adapterutil.ParamString(request.Params, "aspectRatio"); ratio != "" {
		payload[fieldOr(wire.RatioField, "aspect_ratio")] = ratio
	}
	if resolution := adapterutil.ParamString(request.Params, "resolution"); resolution != "" {
		payload[fieldOr(wire.ResolutionField, "resolution")] = resolution
	}
	// 画质档位（标准/FAST/MINI 之类）各家叫法不同，字段名由方言决定。
	if quality := adapterutil.ParamString(request.Params, "quality"); quality != "" {
		payload[fieldOr(wire.QualityField, "quality")] = quality
	}
	// 模式：只有对方有这个概念时才发，并把我们的取值翻成它的取值。
	if mode := adapterutil.ParamString(request.Params, "videoMode"); mode != "" && wire.ModeField != "" {
		payload[wire.ModeField] = fieldOr(wire.ModeValues[mode], mode)
	}
	// 每家固定要带、与我们无关的字段（例如 KOKO 的 count=1）。
	for key, value := range wire.Extra {
		payload[key] = value
	}
	if negative := adapterutil.ParamString(request.Params, "negativePrompt"); negative != "" {
		payload["negative_prompt"] = negative
	}
	if value, ok := adapterutil.ParamBoolValueOnly(request.Params, "generateAudio"); ok {
		payload["generate_audio"] = value
	}
	if value, ok := adapterutil.ParamBoolValueOnly(request.Params, "watermark"); ok {
		payload["watermark"] = value
	}
	if seed := adapterutil.ParamIntPointer(request.Params, "seed"); seed != nil && *seed >= 0 {
		payload["seed"] = *seed
	}
	references := adapterutil.CompactStrings(request.ReferenceURLs)
	if len(references) > 0 {
		if p.Model.MaxReferenceImages <= 0 {
			return nil, fmt.Errorf("模型未声明参考素材能力")
		}
		if len(references) > p.Model.MaxReferenceImages {
			return nil, fmt.Errorf("模型最多 %d 个参考素材", p.Model.MaxReferenceImages)
		}
		payload[fieldOr(wire.ReferenceField, "image_urls")] = references
	}
	return payload, nil
}

// noun names the produced asset in user-facing messages.
func (p *AsyncMediaProvider) noun() string {
	if p.Model.Kind == generation.KindAudio {
		return "音频"
	}
	return "视频"
}

// endpoint fills one configured endpoint template. An empty result means the
// definition neither configured the path nor owns a family default.
func (p *AsyncMediaProvider) endpoint(configured, fallback, id string) string {
	path := strings.TrimSpace(configured)
	if path == "" {
		// Only the video family has a conventional layout to fall back on.
		if p.Model.Kind != generation.KindVideo {
			return ""
		}
		path = fallback
	}
	if id == "" {
		return path
	}
	return strings.ReplaceAll(path, "{id}", url.PathEscape(id))
}

// mimeType keeps a specific upstream content type and otherwise names the
// conventional container for this asset kind.
func (p *AsyncMediaProvider) mimeType(header string) string {
	mimeType := header
	if index := strings.IndexByte(mimeType, ';'); index >= 0 {
		mimeType = mimeType[:index]
	}
	mimeType = strings.TrimSpace(mimeType)
	prefix, fallback := "video/", "video/mp4"
	if p.Model.Kind == generation.KindAudio {
		prefix, fallback = "audio/", "audio/mpeg"
	}
	if !strings.HasPrefix(mimeType, prefix) {
		return fallback
	}
	return mimeType
}

func taskPrefix(request generation.Request) string {
	if request.RouteID != "" {
		return request.RouteID
	}
	return request.ModelID
}

// lookupStrings reads the first non-empty string among keys, checking the
// response body as well as a nested "data" object.
func lookupStrings(payload map[string]any, keys []string) []string {
	values := make([]string, 0, len(keys)*2)
	for _, key := range keys {
		if value, ok := adapterutil.StringValue(payload[key]); ok {
			values = append(values, strings.TrimSpace(value))
		}
	}
	if data, ok := payload["data"].(map[string]any); ok {
		for _, key := range keys {
			if value, ok := adapterutil.StringValue(data[key]); ok {
				values = append(values, strings.TrimSpace(value))
			}
		}
	}
	return values
}

func taskStatus(payload map[string]any) string {
	return adapterutil.FirstNonEmpty(lookupStrings(payload, taskStatusKeys)...)
}

// fieldOr 返回方言声明的字段名，留空时用协议默认名。
func fieldOr(configured, fallback string) string {
	if value := strings.TrimSpace(configured); value != "" {
		return value
	}
	return fallback
}

// normalizeStatus 先按模型声明的方言归一，再回落到内置词表。
//
// 方言存在的理由：各家中转的状态词不一样（KOKO 有 submitting/queued，
// lingdong 只有 processing/completed/failed，token6688 用 processing），
// 内置词表覆盖了常见写法，剩下的由 wire.statusValues 补。
func (p *AsyncMediaProvider) normalizeStatus(payload map[string]any) string {
	wire := p.Model.wire()
	keys := taskStatusKeys
	if len(wire.StatusKeys) > 0 {
		// 方言声明的键优先，内置键兜底，避免对方换字段名时整条链路失联。
		keys = append(append([]string{}, wire.StatusKeys...), taskStatusKeys...)
	}
	raw := strings.ToLower(strings.TrimSpace(adapterutil.FirstNonEmpty(lookupStrings(payload, keys)...)))
	if mapped, ok := wire.StatusValues[raw]; ok {
		return mapped
	}
	return adapterutil.NormalizeVideoStatus(raw)
}

// assetURL 先按方言声明的路径找结果地址，再回落到内置路径表。
func (p *AsyncMediaProvider) assetURL(payload map[string]any) string {
	for _, path := range p.Model.wire().ResultPaths {
		value := digPath(payload, path)
		if strings.HasPrefix(value, "https://") || strings.HasPrefix(value, "http://") {
			return value
		}
	}
	return firstAssetURL(payload)
}

func taskFailure(payload map[string]any) string {
	for _, key := range taskFailureKeys {
		switch typed := payload[key].(type) {
		case string:
			if strings.TrimSpace(typed) != "" {
				return strings.TrimSpace(typed)
			}
		case map[string]any:
			if message, ok := adapterutil.StringValue(typed["message"]); ok && strings.TrimSpace(message) != "" {
				return strings.TrimSpace(message)
			}
		}
	}
	if data, ok := payload["data"].(map[string]any); ok {
		return taskFailure(data)
	}
	return ""
}

func firstAssetURL(payload map[string]any) string {
	for _, path := range assetURLPaths {
		if value := digPath(payload, path); value != "" && (strings.HasPrefix(value, "https://") || strings.HasPrefix(value, "http://")) {
			return value
		}
	}
	return ""
}

// digPath walks a dot-separated path through nested objects and arrays.
func digPath(value any, path string) string {
	current := value
	for _, segment := range strings.Split(path, ".") {
		switch typed := current.(type) {
		case map[string]any:
			current = typed[segment]
		case []any:
			index, err := strconv.Atoi(segment)
			if err != nil || index < 0 || index >= len(typed) {
				return ""
			}
			current = typed[index]
		default:
			return ""
		}
	}
	text, ok := adapterutil.StringValue(current)
	if !ok {
		return ""
	}
	return strings.TrimSpace(text)
}
