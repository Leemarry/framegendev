package custom

import (
	"encoding/json"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

// 三家中转的实测写法（文档见 docs/dev/custom-provider-video-import.md）：
//
//	KOKO      POST /videos             ratio         images        mode
//	lingdong  POST /video/generations  ratio         images        —
//	token6688 POST /videos/generations aspect_ratio  images        mode
//
// 这里断言「只改 Wire、不改代码」就能覆盖三种方言。
func videoModelWithWire(wire *Wire) Model {
	return Model{
		ID:                 "seedance-2-0-promo",
		Name:               "Seedance 2.0 Promo",
		Kind:               generation.KindVideo,
		Protocol:           Videos,
		Generation:         true,
		MaxReferenceImages: 9,
		Wire:               wire,
	}
}

func TestPayloadUsesWireFieldNames(t *testing.T) {
	request := generation.Request{
		Prompt:        "镜01 …",
		ReferenceURLs: []string{"https://cdn.example.com/character.jpg"},
		Params: map[string]any{
			"duration":    "5",
			"aspectRatio": "9:16",
			"resolution":  "720p",
			"quality":     "standard",
			"videoMode":   "reference",
		},
	}

	cases := []struct {
		name     string
		wire     *Wire
		ratioKey string
		refKey   string
		modeKey  string
		modeVal  string
	}{
		{
			name:     "KOKO 方言",
			wire:     &Wire{RatioField: "ratio", ReferenceField: "images", ModeField: "mode", ModeValues: map[string]string{"reference": "reference"}, Extra: map[string]any{"count": 1}},
			ratioKey: "ratio", refKey: "images", modeKey: "mode", modeVal: "reference",
		},
		{
			name:     "lingdong 方言",
			wire:     &Wire{RatioField: "ratio", ReferenceField: "images"},
			ratioKey: "ratio", refKey: "images",
		},
		{
			name:     "token6688 方言",
			wire:     &Wire{RatioField: "aspect_ratio", ReferenceField: "images", ModeField: "mode"},
			ratioKey: "aspect_ratio", refKey: "images", modeKey: "mode", modeVal: "reference",
		},
	}

	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			provider := &AsyncMediaProvider{Model: videoModelWithWire(test.wire)}
			payload, err := provider.payload(request)
			if err != nil {
				t.Fatalf("payload 失败: %v", err)
			}
			if payload[test.ratioKey] != "9:16" {
				t.Fatalf("比例应写在 %q，实际 payload=%v", test.ratioKey, payload)
			}
			if _, ok := payload["aspect_ratio"]; ok && test.ratioKey != "aspect_ratio" {
				t.Fatalf("不应再写默认字段 aspect_ratio: %v", payload)
			}
			refs, ok := payload[test.refKey].([]string)
			if !ok || len(refs) != 1 {
				t.Fatalf("参考图应写在 %q: %v", test.refKey, payload)
			}
			if payload["quality"] != "standard" {
				t.Fatalf("画质应透传: %v", payload)
			}
			if test.modeKey != "" && payload[test.modeKey] != test.modeVal {
				t.Fatalf("模式应写在 %q: %v", test.modeKey, payload)
			}
		})
	}
}

// 零值 Wire 必须与改动前完全一致，否则会破坏已有供应商。
func TestPayloadWithoutWireKeepsDefaults(t *testing.T) {
	provider := &AsyncMediaProvider{Model: videoModelWithWire(nil)}
	payload, err := provider.payload(generation.Request{
		Prompt:        "hello",
		ReferenceURLs: []string{"https://cdn.example.com/a.jpg"},
		Params:        map[string]any{"aspectRatio": "16:9"},
	})
	if err != nil {
		t.Fatalf("payload 失败: %v", err)
	}
	if payload["model"] != "seedance-2-0-promo" || payload["prompt"] != "hello" {
		t.Fatalf("默认字段名被改动: %v", payload)
	}
	if payload["aspect_ratio"] != "16:9" {
		t.Fatalf("默认比例字段应为 aspect_ratio: %v", payload)
	}
	if _, ok := payload["image_urls"]; !ok {
		t.Fatalf("默认参考图字段应为 image_urls: %v", payload)
	}
	if _, ok := payload["mode"]; ok {
		t.Fatalf("未声明 ModeField 时不应发 mode: %v", payload)
	}
}

func TestNormalizeStatusUsesWireValues(t *testing.T) {
	provider := &AsyncMediaProvider{Model: videoModelWithWire(&Wire{
		StatusKeys:   []string{"status"},
		StatusValues: map[string]string{"submitting": "submitted", "queued": "submitted"},
	})}
	if got := provider.normalizeStatus(map[string]any{"status": "submitting"}); got != "submitted" {
		t.Fatalf("submitting 应归一为 submitted，实际 %q", got)
	}
	if got := provider.normalizeStatus(map[string]any{"status": "completed"}); got != "completed" {
		t.Fatalf("completed 应保持，实际 %q", got)
	}
}

func TestDecodeAssetsUsesWireResultPaths(t *testing.T) {
	provider := &AsyncMediaProvider{Model: videoModelWithWire(&Wire{
		ResultPaths: []string{"data.video_url"},
	})}
	payload := map[string]any{"data": map[string]any{"video_url": "https://cdn.example.com/out.mp4"}}
	assets, err := provider.decodeAssets(payload)
	if err != nil || len(assets) != 1 || assets[0].URL != "https://cdn.example.com/out.mp4" {
		t.Fatalf("应按 data.video_url 取到地址，assets=%+v err=%v", assets, err)
	}
}

// Wire 必须能原样往返 JSON，否则配置保存一次就丢。
func TestWireRoundTripsJSON(t *testing.T) {
	original := videoModelWithWire(&Wire{
		RatioField:     "ratio",
		ReferenceField: "images",
		ModeField:      "mode",
		ModeValues:     map[string]string{"reference": "reference"},
		Extra:          map[string]any{"count": float64(1)},
		StatusValues:   map[string]string{"submitting": "submitted"},
		ResultPaths:    []string{"video_url"},
	})
	encoded, err := json.Marshal(original)
	if err != nil {
		t.Fatalf("序列化失败: %v", err)
	}
	var decoded Model
	if err := json.Unmarshal(encoded, &decoded); err != nil {
		t.Fatalf("反序列化失败: %v", err)
	}
	if decoded.Wire == nil || decoded.Wire.ReferenceField != "images" || decoded.Wire.ModeValues["reference"] != "reference" {
		t.Fatalf("Wire 往返丢失: %+v", decoded.Wire)
	}
}

// 画质、分辨率、比例必须出现在视频路由参数里，否则界面上没有入口，
// 用户只能吃对方默认档位——这正是「生成出来形状不对」的直接原因。
func TestVideoRouteParamsExposeQualityResolutionRatio(t *testing.T) {
	model := videoModelWithWire(nil)
	model.Qualities = []string{"standard", "fast", "mini"}
	model.Resolutions = []string{"480p", "720p", "1080p"}
	model.Ratios = []string{"16:9", "9:16"}
	model.Durations = []string{"4", "5", "10"}

	names := map[string]generation.ParamSpec{}
	for _, param := range routeParams(model) {
		names[param.Name] = param
	}
	for _, want := range []string{"duration", "aspectRatio", "resolution", "quality"} {
		if _, ok := names[want]; !ok {
			t.Fatalf("视频参数缺少 %q，实际有 %v", want, names)
		}
	}
	if len(names["quality"].Options) != 3 {
		t.Fatalf("画质应有 3 个选项，实际 %v", names["quality"].Options)
	}
	if len(names["resolution"].Options) != 3 {
		t.Fatalf("分辨率应有 3 个选项，实际 %v", names["resolution"].Options)
	}
	if len(names["aspectRatio"].Options) != 2 {
		t.Fatalf("比例应有 2 个选项，实际 %v", names["aspectRatio"].Options)
	}
}

// 没声明画质时不能凭空造一个下拉，避免给用户看到对方不支持的档位。
func TestVideoRouteParamsOmitUndeclaredQuality(t *testing.T) {
	model := videoModelWithWire(nil)
	model.Resolutions = []string{"720p"}
	for _, param := range routeParams(model) {
		if param.Name == "quality" {
			t.Fatalf("未声明 Qualities 时不应有画质参数")
		}
	}
}
