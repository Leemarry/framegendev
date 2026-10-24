// Package custom implements portable, declarative provider connections.
package custom

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/url"
	"regexp"
	"strings"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

// Supported wire protocols. Base URLs include the API root (for example /v1).
const (
	Chat      = "openai-completions"
	Responses = "openai-responses"
	Anthropic = "anthropic-messages"
	Images    = "openai-images"
	// Videos and Audios are the asynchronous media-task family: submit once, then
	// poll a task id until the relay reports a finished asset. They share one
	// implementation and differ only in what the finished asset is.
	Videos = "openai-video"
	Audios = "openai-audio"
	// ComfyUI drives a local instance with a workflow the user exported in API
	// format. It is not an OpenAI shape at all: the workflow JSON is the request,
	// and /prompt + /history are the transport.
	ComfyUI = "comfyui"
)

// ProtocolValues lists every wire protocol a definition may declare, in the
// order the settings UI presents them.
var ProtocolValues = []string{Chat, Responses, Anthropic, Images, Videos, Audios, ComfyUI}

// IsAsyncMediaProtocol reports whether the protocol submits a provider task and polls it.
func IsAsyncMediaProtocol(protocol string) bool {
	return protocol == Videos || protocol == Audios
}

// IsAsyncProtocol reports whether the protocol returns a task id that a later
// poll finishes, instead of the finished asset itself.
func IsAsyncProtocol(protocol string) bool {
	return IsAsyncMediaProtocol(protocol) || protocol == ComfyUI
}

// NeedsAPIKey reports whether the definition requires a stored credential. A local
// ComfyUI instance authenticates nothing, so such a definition needs no key.
func (d Definition) NeedsAPIKey() bool {
	for _, m := range d.Models {
		if m.Protocol != ComfyUI {
			return true
		}
	}
	return false
}

// Connection modes. They describe how a definition was assembled, not how it is called.
//
// Aggregate definitions are added by pasting a base URL and a key: the model list
// comes from the endpoint's own /models, and capabilities are inferred from model
// ids. Custom definitions spell out every model by hand.
const (
	ModeAggregate = "aggregate"
	ModeCustom    = "custom"
)

// ErrInvalid identifies an invalid portable definition.
var ErrInvalid = errors.New("invalid custom provider")
var identifier = regexp.MustCompile(`^[a-z][a-z0-9_-]{0,63}$`)

// Definition is the versioned, credential-free import/export contract.
type Definition struct {
	SchemaVersion int    `json:"schemaVersion"`
	ID            string `json:"id"`
	Name          string `json:"name"`
	BaseURL       string `json:"baseURL"`
	Enabled       bool   `json:"enabled"`
	// Mode defaults to ModeCustom so definitions written before it existed
	// keep their original meaning.
	Mode   string  `json:"mode,omitempty"`
	Models []Model `json:"models"`
}

// ConnectionMode normalises an empty mode to ModeCustom.
func (d Definition) ConnectionMode() string {
	if d.Mode == "" {
		return ModeCustom
	}
	return d.Mode
}

// Model declares a remote model and explicitly selected capabilities.
type Model struct {
	ID                 string          `json:"id"`
	Name               string          `json:"name"`
	Kind               generation.Kind `json:"kind"`
	Protocol           string          `json:"protocol"`
	Streaming          bool            `json:"streaming"`
	Tools              bool            `json:"tools"`
	Vision             bool            `json:"vision"`
	ContextWindow      int             `json:"contextWindow,omitempty"`
	MaxOutputTokens    int             `json:"maxOutputTokens,omitempty"`
	Generation         bool            `json:"generation"`
	Editing            bool            `json:"editing"`
	MaxReferenceImages int             `json:"maxReferenceImages,omitempty"`
	Sizes              []string        `json:"sizes,omitempty"`
	Qualities          []string        `json:"qualities,omitempty"`
	OutputFormats      []string        `json:"outputFormats,omitempty"`

	// Video-only declarations. Durations, Resolutions and Ratios become the
	// route's select params so the picker only offers values the relay accepts.
	Durations   []string                `json:"durations,omitempty"`
	Resolutions []string                `json:"resolutions,omitempty"`
	Ratios      []string                `json:"ratios,omitempty"`
	VideoModes  []string                `json:"videoModes,omitempty"`
	ParamCombos []generation.ParamCombo `json:"paramCombos,omitempty"`
	// The three paths below are the whole reason a protocol family is enough
	// for many relays: they differ in URL layout, not in semantics.
	SubmitPath  string `json:"submitPath,omitempty"`
	PollPath    string `json:"pollPath,omitempty"`
	ContentPath string `json:"contentPath,omitempty"`
	// Workflow is a ComfyUI workflow exported with "Save (API Format)". The
	// placeholders below are replaced at submit time; see comfyui.go.
	Workflow string `json:"workflow,omitempty"`
	// A local workflow takes concrete pixels and a frame count, while the user
	// picks semantic values like "768p" and "5 秒". These two tables are what
	// converts one into the other, so supporting a new workflow is configuration,
	// not a new adapter branch.
	FrameGrid *FrameGrid `json:"frameGrid,omitempty"`
	// Pixels is the resolution × ratio table for local workflows. It is separate
	// from Sizes above, which is the image-model aspect list.
	Pixels Pixels `json:"pixels,omitempty"`
	// Wire 是这条模型的「方言表」：只描述字段名和取值映射，不含任何厂商分支。
	// 新增一家中转 = 填一段 Wire，不改代码。
	Wire *Wire `json:"wire,omitempty"`
}

// Wire describes how a canonical generation request is spelled on the wire.
//
// 背景：每个中转的骨架都一样（POST 建任务 → 拿 id → GET 轮询 → 取 URL），
// 但字段名各家不同。实测三家：
//
//	KOKO      POST /videos             ratio         images
//	lingdong  POST /video/generations  ratio         images
//	token6688 POST /videos/generations aspect_ratio  images
//
// 所以抽象只做一件事：把「我们的字段」映射成「对方的字段」。
// 所有字段留空即使用协议默认值，零值 Wire 等价于改动前的行为。
type Wire struct {
	// 请求体字段名。留空用协议默认（model / prompt / duration / aspect_ratio / resolution）。
	ModelField      string `json:"modelField,omitempty"`
	PromptField     string `json:"promptField,omitempty"`
	DurationField   string `json:"durationField,omitempty"`
	RatioField      string `json:"ratioField,omitempty"`
	ResolutionField string `json:"resolutionField,omitempty"`
	QualityField    string `json:"qualityField,omitempty"`
	ReferenceField  string `json:"referenceField,omitempty"`
	// ModeField 为空表示对方没有模式概念（如 lingdong，靠有没有参考图区分）。
	ModeField string `json:"modeField,omitempty"`
	// ModeValues 把我们的生成模式映射成对方取值，例如
	// {"text":"text-to-video","reference":"reference","startEndRequired":"first-frame"}。
	ModeValues map[string]string `json:"modeValues,omitempty"`
	// Extra 是每家固定要带、但与我们无关的字段，例如 {"count":1}。
	Extra map[string]any `json:"extra,omitempty"`
	// 状态归一：额外的状态字段名与取值映射。内置的 NormalizeVideoStatus
	// 已覆盖 completed/failed/running/submitted，这里只补对方特有的词。
	StatusKeys   []string          `json:"statusKeys,omitempty"`
	StatusValues map[string]string `json:"statusValues,omitempty"`
	// 结果地址的键路径，支持点号下钻，例如 "data.video_url"。
	ResultPaths []string `json:"resultPaths,omitempty"`
}

// wire returns the declared dialect, or an empty one when the model keeps the
// protocol defaults.
func (m Model) wire() Wire {
	if m.Wire == nil {
		return Wire{}
	}
	return *m.Wire
}

// FrameGrid converts a requested duration into the frame count a workflow expects,
// following frames = ceil((seconds × FPS − Offset) / Step) × Step + Offset.
// It is declared per model because every video model rounds differently.
type FrameGrid struct {
	FPS    float64 `json:"fps"`
	Step   int     `json:"step"`
	Offset int     `json:"offset"`
}

// Frames returns the frame count for a duration in seconds, or 0 when the
// declaration cannot answer.
func (g FrameGrid) Frames(seconds float64) int {
	if g.FPS <= 0 || g.Step <= 0 || g.Offset < 0 || seconds <= 0 {
		return 0
	}
	steps := math.Ceil((seconds*g.FPS - float64(g.Offset)) / float64(g.Step))
	if steps < 1 {
		return 0
	}
	return int(steps)*g.Step + g.Offset
}

// Pixels maps a declared resolution and ratio to concrete pixels. Preset names such
// as "0.2MP" or "768p" are labels, not derivable arithmetic: 0.2MP 16:9 is 608×352,
// which is 0.214MP. So the pixels are declared, never guessed.
type Pixels map[string]map[string][2]int

// Pixel returns the declared pixels for a resolution and ratio.
func (p Pixels) Pixel(resolution, ratio string) ([2]int, bool) {
	ratios, ok := p[resolution]
	if !ok {
		return [2]int{}, false
	}
	if pair, ok := ratios[ratio]; ok && pair[0] > 0 && pair[1] > 0 {
		return pair, true
	}
	// A single-ratio preset does not need the ratio to disambiguate.
	if ratio == "" && len(ratios) == 1 {
		for _, pair := range ratios {
			if pair[0] > 0 && pair[1] > 0 {
				return pair, true
			}
		}
	}
	return [2]int{}, false
}

// Validate validates without making requests or executing source code.
func (d Definition) Validate() error {
	fail := func(message string) error { return fmt.Errorf("%w: %s", ErrInvalid, message) }
	if d.SchemaVersion != 1 {
		return fail("不支持的配置文件版本")
	}
	if !identifier.MatchString(d.ID) {
		return fail("供应商 ID 须以小写字母开头，仅含小写字母、数字、横线或下划线，最多 64 位")
	}
	if strings.TrimSpace(d.Name) == "" || len(d.Name) > 200 {
		return fail("供应商名称不能为空或过长")
	}
	if err := ValidateURL(d.BaseURL); err != nil {
		return err
	}
	switch d.Mode {
	case "", ModeCustom, ModeAggregate:
	default:
		return fail("不支持的接入方式")
	}
	if len(d.Models) == 0 || len(d.Models) > 200 {
		return fail("需要 1 至 200 个模型")
	}
	seen := map[string]bool{}
	for _, m := range d.Models {
		if strings.TrimSpace(m.ID) == "" || m.ID != strings.TrimSpace(m.ID) || len(m.ID) > 200 || strings.ContainsAny(m.ID, "\r\n") {
			return fail("模型 ID 无效")
		}
		key := m.Protocol + ":" + m.ID
		if seen[key] {
			return fail("相同协议下的模型 ID 重复")
		}
		seen[key] = true
		if err := validateCapabilities(m); err != nil {
			return fail(m.ID + ": " + err.Error())
		}
		if strings.TrimSpace(m.Name) == "" || len(m.Name) > 200 {
			return fail("模型名称不能为空或过长")
		}
		if m.ContextWindow < 0 || m.MaxOutputTokens < 0 || (m.ContextWindow > 0 && m.MaxOutputTokens > m.ContextWindow) {
			return fail("模型 token 上限无效")
		}
		switch m.Protocol {
		case Chat, Responses, Anthropic:
			if m.Kind != generation.KindText || m.Generation || m.Editing {
				return fail("文本协议与模型能力不匹配")
			}
		case Images:
			if m.Kind != generation.KindImage || (!m.Generation && !m.Editing) || m.Streaming || m.Tools || m.Vision {
				return fail("图片协议与模型能力不匹配")
			}
			if m.MaxReferenceImages < 0 || m.MaxReferenceImages > 16 || (m.Editing && m.MaxReferenceImages == 0) {
				return fail("图片编辑需声明 1 至 16 张参考图")
			}
			for _, format := range m.OutputFormats {
				if format != "png" && format != "jpeg" && format != "webp" {
					return fail("不支持的图片输出格式")
				}
			}
		case Videos, Audios:
			if message := asyncMediaProblem(m); message != "" {
				return fail(message)
			}
		case ComfyUI:
			if message := comfyUIProblem(m); message != "" {
				return fail(message)
			}
		default:
			return fail("不支持的协议")
		}
	}
	return nil
}

// asyncMediaProblem describes what is wrong with an asynchronous media model, or "" when
// it is valid. The two protocols share every rule except the asset they produce and the
// endpoints they may default to, so the check exists once.
func asyncMediaProblem(m Model) string {
	wantKind := generation.KindVideo
	problem := "视频协议与模型能力不匹配"
	if m.Protocol == Audios {
		wantKind = generation.KindAudio
		problem = "音频协议与模型能力不匹配"
	}
	if m.Kind != wantKind || !m.Generation || m.Streaming || m.Tools || m.Vision || m.Editing {
		return problem
	}
	if m.MaxReferenceImages < 0 || m.MaxReferenceImages > 30 {
		return "参考素材数量需在 0 至 30 之间"
	}
	// Only the video family has a reference contract we can honour (image_urls).
	// Accepting the field for audio would send image references to an audio relay.
	if m.Protocol == Audios && m.MaxReferenceImages > 0 {
		return "音频协议暂不支持参考素材"
	}
	for _, path := range []string{m.SubmitPath, m.PollPath, m.ContentPath} {
		if path == "" {
			continue
		}
		if !strings.HasPrefix(path, "/") {
			return "接口路径需以 / 开头"
		}
		if strings.ContainsAny(path, " \r\n") {
			return "接口路径不能包含空白字符"
		}
	}
	if m.PollPath != "" && !strings.Contains(m.PollPath, "{id}") {
		return "查询路径需包含 {id} 占位符"
	}
	if m.ContentPath != "" && !strings.Contains(m.ContentPath, "{id}") {
		return "下载路径需包含 {id} 占位符"
	}
	// Audio relays have no common layout, so an audio model states its own endpoints
	// instead of inheriting a video default that probably does not exist there.
	if m.Protocol == Audios && (m.SubmitPath == "" || m.PollPath == "") {
		return "音频接口没有统一布局，请填写提交与查询路径"
	}
	return ""
}

// comfyUIProblem describes what is wrong with a ComfyUI model, or "" when it is valid.
// The workflow is parsed here so a typo is caught when the user saves, not when a
// generation has already been paid for.
func comfyUIProblem(m Model) string {
	if (m.Kind != generation.KindVideo && m.Kind != generation.KindImage) || !m.Generation || m.Streaming || m.Tools || m.Vision || m.Editing {
		return "ComfyUI 协议只支持文生图片或文生视频"
	}
	if m.MaxReferenceImages < 0 || m.MaxReferenceImages > 30 {
		return "参考素材数量需在 0 至 30 之间"
	}
	if strings.TrimSpace(m.Workflow) == "" {
		return "ComfyUI 模型需要粘贴 API 格式的工作流"
	}
	if grid := m.FrameGrid; grid != nil && (grid.FPS <= 0 || grid.Step <= 0 || grid.Offset < 0) {
		return "帧数网格需满足 fps 大于 0、step 大于 0、offset 不为负"
	}
	for resolution, ratios := range m.Pixels {
		if len(ratios) == 0 {
			return "分辨率 " + resolution + " 没有对应的画面比例像素"
		}
		for ratio, pair := range ratios {
			if pair[0] <= 0 || pair[1] <= 0 {
				return "分辨率 " + resolution + " 的 " + ratio + " 像素无效"
			}
		}
	}
	declared := comfyCleanWorkflow(m.Workflow)
	// A declared capability list becomes a picker, so the numbers behind it must exist.
	if len(m.Durations) > 0 && strings.Contains(declared, "{{length}}") && m.FrameGrid == nil {
		return "工作流用了 {{length}}，声明时长时需同时给出帧数网格 frameGrid"
	}
	if len(m.Resolutions) > 0 && (strings.Contains(declared, "{{width}}") || strings.Contains(declared, "{{height}}")) && len(m.Pixels) == 0 {
		return "工作流用了 {{width}}/{{height}}，声明分辨率时需同时给出像素表 pixels"
	}
	// A workflow with placeholders is not valid JSON on its own, so it is checked
	// with stand-in values: that still catches a truncated or malformed export.
	probe := comfySubstitute(declared, comfyProbeValues())
	if leftover := comfyLeftoverPlaceholder(probe); leftover != "" {
		return "工作流里有无法识别的占位符 " + leftover
	}
	var workflow map[string]any
	if err := json.Unmarshal([]byte(probe), &workflow); err != nil {
		return "工作流不是有效的 API 格式 JSON"
	}
	if len(workflow) == 0 {
		return "工作流不能为空"
	}
	return ""
}

// ValidateURL rejects credentials and ambiguous API roots; local endpoints are supported.
func ValidateURL(value string) error {
	u, err := url.Parse(value)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || strings.ContainsAny(value, "\r\n") {
		return fmt.Errorf("%w: Base URL 必须是无账号、查询参数及片段的 HTTP(S) API 根地址", ErrInvalid)
	}
	return nil
}

// ProviderID reserves a namespace separate from built-in provider IDs.
func (d Definition) ProviderID() string { return "custom-" + d.ID }

// KeyName is the existing credential store key for a definition.
func KeyName(id string) string { return "custom-provider:" + id + ":api-key" }

// RouteID remains stable across display name, endpoint and credential changes.
func (d Definition) RouteID(m Model) string {
	h := sha256.Sum256([]byte(m.Protocol + "\x00" + m.ID))
	return d.ProviderID() + "-" + hex.EncodeToString(h[:12])
}

// Route builds the existing generation contract for one custom model.
func (d Definition) Route(m Model) generation.ModelRoute {
	id := d.RouteID(m)
	supportsReferenceURLs := m.Editing || m.Vision
	if m.Kind == generation.KindVideo || m.Kind == generation.KindAudio || m.Protocol == ComfyUI {
		supportsReferenceURLs = m.MaxReferenceImages > 0
	}
	authKeys := []string{KeyName(d.ID)}
	if m.Protocol == ComfyUI {
		// A local ComfyUI instance authenticates nothing, so the route must not
		// stay unavailable just because no credential was ever stored.
		authKeys = nil
	}
	return generation.ModelRoute{ID: id, FamilyID: id, VersionID: id, LegacyModelID: id, Label: m.Name, Kind: m.Kind, Provider: d.ProviderID(), Model: m.ID, Adapter: m.Protocol, Async: IsAsyncProtocol(m.Protocol), Status: generation.RouteStatusAvailable, SupportsReferenceURLs: supportsReferenceURLs, MaxReferenceURLs: m.MaxReferenceImages, AuthKeys: authKeys, Params: routeParams(m), Combos: modelParamCombos(m)}
}

// paramSource is one declared capability list and the route param it feeds.
type paramSource struct {
	name   string
	label  string
	values []string
}

// routeParams turns declared capabilities into the picker's select params.
// A model with no declared values simply exposes no param, which keeps the
// request honest instead of guessing a value the relay never confirmed.
func routeParams(m Model) []generation.ParamSpec {
	resolutions, ratios := modelPixelOptions(m)
	var sources []paramSource
	switch m.Kind {
	case generation.KindImage:
		sources = []paramSource{
			{"size", "尺寸", m.Sizes},
			{"quality", "质量", m.Qualities},
			{"outputFormat", "输出格式", m.OutputFormats},
		}
	case generation.KindAudio:
		sources = []paramSource{
			{"duration", "时长", m.Durations},
		}
	case generation.KindVideo:
		sources = []paramSource{
			{"duration", "时长", m.Durations},
			{"aspectRatio", "画面比例", ratios},
			{"resolution", "分辨率", resolutions},
			// 画质档位（标准 / FAST / MINI 之类）。中转的档位直接决定单价，
			// 不声明就没有这个下拉，用户只能按对方默认档位付费。
			{"quality", "画质", m.Qualities},
			{"videoMode", "生成模式", m.VideoModes},
		}
	}
	params := []generation.ParamSpec{}
	for _, source := range sources {
		if len(source.values) == 0 {
			continue
		}
		options := make([]generation.ParamOption, 0, len(source.values))
		for _, value := range source.values {
			label := value
			if source.name == "videoMode" {
				label = videoModes[value].label
			}
			options = append(options, generation.ParamOption{Label: label, Value: value})
		}
		params = append(params, generation.ParamSpec{Name: source.name, Label: source.label, Type: "select", Options: options, Default: source.values[0]})
	}
	if m.Protocol == ComfyUI {
		for _, param := range comfyRawParams() {
			if !strings.Contains(m.Workflow, "{{"+param.Name+"}}") {
				continue
			}
			if (param.Name == "width" || param.Name == "height") && len(m.Pixels) > 0 || param.Name == "length" && m.FrameGrid != nil {
				continue
			}
			params = append(params, param)
		}
	}
	return params
}

// comfyRawParams are the numbers a workflow uses when it declares no capability
// lists at all, i.e. when the user writes width/height/length placeholders by hand.
func comfyRawParams() []generation.ParamSpec {
	return []generation.ParamSpec{
		{Name: "width", Label: "宽度", Type: "number", Default: 1024},
		{Name: "height", Label: "高度", Type: "number", Default: 1024},
		{Name: "length", Label: "帧数", Type: "number", Default: 81},
		{Name: "seed", Label: "种子（-1 表示随机）", Type: "number", Default: -1},
	}
}
