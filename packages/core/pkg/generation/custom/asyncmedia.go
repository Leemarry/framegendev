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
	Definition    Definition
	Model         Model
	APIKey        string
	Client        *http.Client
	scriptCommand []string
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
func (p *AsyncMediaProvider) submit(ctx context.Context, request generation.Request) (generation.Response, error) {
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
	resp, err := Request(ctx, p.Client, p.Definition.BaseURL, path, p.Model.Protocol, p.APIKey, "application/json", bytes.NewReader(body), p.Definition.Auth)
	if err != nil {
		return generation.Response{}, err
	}
	defer resp.Body.Close()
	result, err := decodeMediaPayload(resp.Body)
	if err != nil {
		return generation.Response{}, fmt.Errorf("%s接口返回了无效 JSON", p.noun())
	}
	status := p.normalizeStatus(result)
	if status == "failed" || result["error"] != nil {
		return generation.Response{}, fmt.Errorf("%s接口错误: %s", p.noun(), SafeError(taskFailure(result), p.APIKey))
	}
	assets, err := p.decodeAssets(result)
	if err != nil {
		return generation.Response{}, err
	}
	if len(assets) > 0 && (status == "completed" || p.rawStatus(result) == "") {
		return generation.Response{Model: p.Model.ID, Status: "completed", Assets: assets}, nil
	}
	taskID := p.taskID(result)
	if taskID == "" {
		return generation.Response{}, fmt.Errorf("%s接口未返回任务 ID", p.noun())
	}
	if status == "completed" {
		assets, err = p.download(ctx, taskID)
		if err != nil {
			return generation.Response{}, err
		}
		return generation.Response{ID: adapterutil.JoinTaskID(taskPrefix(request), taskID), Model: p.Model.ID, Status: status, Assets: assets}, nil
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
	p = p.normalized()
	if p.Model.Protocol == ScriptedHTTP {
		return p.scriptedGet(ctx, id)
	}
	prefix, storedID := adapterutil.SplitTaskID(strings.TrimSpace(id))
	taskID, useDefault, err := decodeMediaTaskID(storedID)
	if err != nil {
		return generation.Response{}, err
	}
	if useDefault {
		p = p.defaultView()
	}
	if taskID == "" {
		return generation.Response{}, fmt.Errorf("任务 ID 无效")
	}
	path := p.endpoint(p.Model.PollPath, defaultVideoPollPath, taskID)
	if path == "" {
		return generation.Response{}, fmt.Errorf("未配置%s查询路径", p.noun())
	}
	resp, err := Request(ctx, p.Client, p.Definition.BaseURL, path, p.Model.Protocol, p.APIKey, "", nil, p.Definition.Auth)
	if err != nil {
		return generation.Response{}, err
	}
	defer resp.Body.Close()
	result, err := decodeMediaPayload(resp.Body)
	if err != nil {
		return generation.Response{}, fmt.Errorf("任务状态返回了无效 JSON")
	}
	status := p.normalizeStatus(result)
	if status == "failed" {
		message := adapterutil.FirstNonEmpty(taskFailure(result), p.noun()+"生成失败")
		return generation.Response{
			ID: adapterutil.JoinTaskID(prefix, storedID), Status: "failed", Model: p.Model.ID,
			Metadata: map[string]any{"error": SafeError(message, p.APIKey)},
		}, nil
	}
	assets, decodeErr := p.decodeAssets(result)
	if decodeErr != nil {
		return generation.Response{}, decodeErr
	}
	if p.rawStatus(result) == "" && len(assets) > 0 {
		status = "completed"
	}
	response := generation.Response{
		ID:     adapterutil.JoinTaskID(prefix, storedID),
		Status: status,
		Model:  p.Model.ID,
	}
	if status != "completed" {
		return response, nil
	}
	if len(assets) == 0 {
		assets, err = p.download(ctx, taskID)
	}
	if err != nil {
		return generation.Response{}, err
	}
	response.Assets = assets
	return response, nil
}

func (p *AsyncMediaProvider) download(ctx context.Context, taskID string) ([]generation.Asset, error) {
	path := p.endpoint(p.Model.ContentPath, defaultVideoContentPath, taskID)
	if path == "" {
		return nil, fmt.Errorf("未配置%s下载路径", p.noun())
	}
	resp, err := Request(ctx, p.Client, p.Definition.BaseURL, path, p.Model.Protocol, p.APIKey, "", nil, p.Definition.Auth)
	if err != nil {
		return nil, fmt.Errorf("下载%s失败: %w", p.noun(), err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, mediaContentLimit+1))
	if err != nil {
		return nil, fmt.Errorf("读取%s失败", p.noun())
	}
	if len(data) == 0 || len(data) > mediaContentLimit {
		return nil, fmt.Errorf("媒体内容为空或超过下载上限")
	}
	contentType := strings.ToLower(strings.TrimSpace(strings.Split(resp.Header.Get("Content-Type"), ";")[0]))
	trimmed := bytes.TrimSpace(data)
	if strings.Contains(contentType, "json") || len(trimmed) > 0 && (trimmed[0] == '{' || trimmed[0] == '[' || trimmed[0] == '"') {
		var payload any
		if json.Unmarshal(data, &payload) != nil {
			return nil, fmt.Errorf("下载接口返回无效 JSON")
		}
		assets, err := p.decodeAssets(payload)
		if err != nil {
			return nil, err
		}
		if len(assets) == 0 {
			return nil, fmt.Errorf("下载接口未返回有效的 URL 或 Base64 内容")
		}
		return assets, nil
	}
	if contentType == "" || contentType == "application/octet-stream" || contentType == "text/plain" {
		contentType = http.DetectContentType(data)
	}
	if !strings.HasPrefix(contentType, string(p.Model.Kind)+"/") && contentType != "application/octet-stream" {
		return nil, fmt.Errorf("下载接口返回非%s媒体内容", p.noun())
	}
	return []generation.Asset{{Kind: p.Model.Kind, Base64: base64.StdEncoding.EncodeToString(data), MIMEType: p.mimeType(contentType)}}, nil
}

func (p *AsyncMediaProvider) payload(request generation.Request) (map[string]any, error) {
	p = p.normalized()
	var err error
	request, err = prepareModelRequest(p.Definition, p.Model, request)
	if err != nil {
		return nil, err
	}
	if p.Model.Protocol == OpenAIVideos {
		return p.openAIVideosPayload(request)
	}
	wire := p.Model.wire()
	payload := map[string]any{}
	for key, value := range wire.Extra {
		if err := setField(payload, key, value); err != nil {
			return nil, err
		}
	}
	fields := []struct {
		path  string
		value any
	}{
		{fieldOr(wire.ModelField, "model"), p.Model.ID},
	}
	if wire.RequestTemplate == nil {
		fields = append(fields, struct {
			path  string
			value any
		}{fieldOr(wire.PromptField, "prompt"), request.Prompt})
	}
	for _, param := range []struct{ name, field string }{
		{"duration", fieldOr(wire.DurationField, "duration")}, {"aspectRatio", fieldOr(wire.RatioField, "aspect_ratio")},
		{"resolution", fieldOr(wire.ResolutionField, "resolution")}, {"quality", fieldOr(wire.QualityField, "quality")},
		{"negativePrompt", "negative_prompt"}, {"watermark", "watermark"}, {"seed", "seed"},
	} {
		if wire.SizeField != "" && (param.name == "aspectRatio" || param.name == "resolution") {
			continue
		}
		if value, ok := request.Params[param.name]; ok && value != nil && value != "" {
			if param.name == "duration" {
				if number, e := strconv.ParseFloat(fmt.Sprint(value), 64); e == nil && number > 0 {
					value = number
				} else {
					return nil, fmt.Errorf("时长必须是正数")
				}
				if wire.DurationAsString != nil && *wire.DurationAsString {
					value = fmt.Sprint(value)
				}
			}
			fields = append(fields, struct {
				path  string
				value any
			}{param.field, value})
		}
	}
	if mode := adapterutil.ParamString(request.Params, "videoMode"); mode != "" && wire.ModeField != "" {
		fields = append(fields, struct {
			path  string
			value any
		}{wire.ModeField, fieldOr(wire.ModeValues[mode], mode)})
	}
	if value, ok := request.Params["generateAudio"]; ok && value != nil {
		enabled, valid := adapterutil.BoolValue(value)
		if !valid {
			return nil, fmt.Errorf("音频开关必须是布尔值")
		}
		// Legacy v1 models declare no audio dialect at all; they keep the
		// historical generate_audio boolean so existing workflows do not break.
		fields = append(fields, struct {
			path  string
			value any
		}{fieldOr(wire.AudioField, "generate_audio"), audioWireValue(wire, enabled)})
	}
	for _, item := range fields {
		if err := setField(payload, item.path, item.value); err != nil {
			return nil, err
		}
	}
	if wire.SizeField != "" {
		size := adapterutil.ParamString(request.Params, "size")
		if size == "" {
			if pixel, ok := p.Model.Pixels.Pixel(adapterutil.ParamString(request.Params, "resolution"), adapterutil.ParamString(request.Params, "aspectRatio")); ok {
				size = fmt.Sprintf("%dx%d", pixel[0], pixel[1])
			}
		}
		if size == "" {
			return nil, fmt.Errorf("尺寸映射需要请求 size 或模型 pixels 声明")
		}
		if err := setField(payload, wire.SizeField, size); err != nil {
			return nil, err
		}
	}
	if wire.RequestTemplate != nil {
		if err := applyRequestTemplate(payload, request, wire.RequestTemplate, p.Model); err != nil {
			return nil, err
		}
	} else if err := p.mapReferences(payload, request, wire); err != nil {
		return nil, err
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
			if p.Model.Capabilities == nil {
				return ""
			}
			fallback = strings.Replace(fallback, "/videos", "/audios", 1)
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
	if p.Model.Kind == generation.KindImage {
		prefix, fallback = "image/", "image/png"
	}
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
		if value, ok := adapterutil.StringValue(pathValue(payload, key)); ok {
			values = append(values, strings.TrimSpace(value))
		}
	}
	if data, ok := payload["data"].(map[string]any); ok {
		for _, key := range keys {
			if value, ok := adapterutil.StringValue(pathValue(data, key)); ok {
				values = append(values, strings.TrimSpace(value))
			}
		}
	}
	return values
}

// fieldOr 返回方言声明的字段名，留空时用协议默认名。
func fieldOr(configured, fallback string) string {
	if value := strings.TrimSpace(configured); value != "" {
		return value
	}
	return fallback
}

// audioWireValue maps the canonical on/off switch onto the upstream dialect.
// Kling takes an enum (native / off) rather than a boolean, so the mapping is
// configuration instead of an adapter branch.
func audioWireValue(wire Wire, enabled bool) any {
	if enabled {
		if wire.AudioOnValue != nil {
			return wire.AudioOnValue
		}
		return true
	}
	if wire.AudioOffValue != nil {
		return wire.AudioOffValue
	}
	return false
}

// normalizeStatus 先按模型声明的方言归一，再回落到内置词表。
//
// 方言存在的理由：各家中转的状态词不一样（KOKO 有 submitting/queued，
// lingdong 只有 processing/completed/failed，token6688 用 processing），
// 内置词表覆盖了常见写法，剩下的由 wire.statusValues 补。
func (p *AsyncMediaProvider) normalizeStatus(payload map[string]any) string {
	wire := p.Model.wire()
	raw := p.rawStatus(payload)
	if mapped, ok := wire.StatusValues[raw]; ok {
		return mapped
	}
	status := adapterutil.NormalizeVideoStatus(raw)
	switch status {
	case "completed", "failed", "running", "submitted":
		return status
	default:
		return "submitted"
	}
}

func (p *AsyncMediaProvider) rawStatus(payload map[string]any) string {
	wire := p.Model.wire()
	keys := taskStatusKeys
	if len(wire.StatusKeys) > 0 {
		// 方言声明的键优先，内置键兜底，避免对方换字段名时整条链路失联。
		keys = append(append([]string{}, wire.StatusKeys...), taskStatusKeys...)
	}
	return strings.ToLower(strings.TrimSpace(adapterutil.FirstNonEmpty(lookupStrings(payload, keys)...)))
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
