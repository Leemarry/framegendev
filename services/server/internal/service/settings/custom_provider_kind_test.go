package settings

import (
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/custom"
)

// 判定规则见 docs/dev/custom-provider-video-import.md。
func TestClassifyDiscoveredKind(t *testing.T) {
	tests := []struct {
		name                   string
		id                     string
		category               string
		capabilities           []string
		supportedEndpointTypes []string
		groupName              string
		want                   generation.Kind
	}{
		{
			name:     "category 显式声明 video",
			id:       "seedance-2-5",
			category: "video",
			want:     generation.KindVideo,
		},
		{
			name:                   "supported_endpoint_types 声明 video（lingdongapi 写法）",
			id:                     "cvk-2.5-1080",
			supportedEndpointTypes: []string{"video"},
			groupName:              "video",
			want:                   generation.KindVideo,
		},
		{
			name:         "上游把视频模型标成 chat 时由名字兜底救回",
			id:           "kling-v3",
			category:     "chat",
			capabilities: []string{"text"},
			want:         generation.KindVideo,
		},
		{
			name:         "普通文本模型不能被名字兜底误收",
			id:           "gpt-5.4",
			category:     "chat",
			capabilities: []string{"text"},
			want:         generation.KindText,
		},
		{
			name:     "image 类别保持 image",
			id:       "gpt-image-2",
			category: "image",
			want:     generation.KindImage,
		},
		{name: "codex family fallback", id: "codex-auto-review", want: generation.KindText},
		{name: "suno family fallback", id: "suno-v6", want: generation.KindAudio},
		{name: "minimax H3 family fallback", id: "minimax-h3-933", want: generation.KindVideo},
		{name: "abbreviated H3 family fallback", id: "mm-h3-768-stable", want: generation.KindVideo},
		{name: "category beats codex hint", id: "codex-auto-review", category: "audio", want: generation.KindAudio},
		{name: "category beats suno hint", id: "suno-v6", category: "image", want: generation.KindImage},
		{name: "video 名字兜底优先于 chat 弱信号", id: "minimax-h3-933", category: "text", want: generation.KindVideo},
		{name: "category beats abbreviated H3 hint", id: "mm-h3-768-stable", category: "audio", want: generation.KindAudio},
		{name: "capabilities beat family hint", id: "suno-v6", capabilities: []string{"video"}, want: generation.KindVideo},
		{name: "responses endpoint beats family hint", id: "suno-v6", supportedEndpointTypes: []string{"openai/responses"}, want: generation.KindText},
		{name: "category beats responses endpoint", id: "codex-auto-review", category: "image", supportedEndpointTypes: []string{"openai/responses"}, want: generation.KindImage},
		{name: "group beats family hint", id: "mm-h3-768-stable", groupName: "image", want: generation.KindImage},
		{name: "opaque gem alias remains unknown", id: "gem-933", want: generation.Kind("unknown")},
		{name: "opaque tt alias remains unknown", id: "tt-768-stable", want: generation.Kind("unknown")},
		{name: "opaque hk alias remains unknown", id: "hk-auto-review", want: generation.Kind("unknown")},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got := classifyDiscoveredKind(
				test.id,
				test.category,
				test.capabilities,
				test.supportedEndpointTypes,
				test.groupName,
			)
			if got != test.want {
				t.Fatalf("classifyDiscoveredKind(%q) = %q, 期望 %q", test.id, got, test.want)
			}
		})
	}
}

// TestClassifyDiscoveredKindRealAggregatorModels 用 lingdongapi 的真实返回做回归。
//
// 该供应商把 17 个出图/出片模型全部标成 category:"chat" + capabilities:["text"]，
// 旧判定让 category 抢先返回 text，于是这些模型混进了「优化模型」下拉。
// 数据来自 2026-10-30 本机 settings.db 的 generation.custom-provider.* 记录。
func TestClassifyDiscoveredKindRealAggregatorModels(t *testing.T) {
	tests := []struct {
		id   string
		want generation.Kind
	}{
		// 视频系：cvk-* 与 minimax-h3 由名字兜底识别。
		{id: "cvk", want: generation.KindVideo},
		{id: "cvk-2.5-1080", want: generation.KindVideo},
		{id: "cvk-原生满血-480", want: generation.KindVideo},
		{id: "minimax-h3-1", want: generation.KindVideo},
		// 图片系：sd-* 前缀与分辨率标记。
		{id: "sd-2.0-特价", want: generation.KindImage},
		{id: "sd-2.5-720-v3", want: generation.KindImage},
		{id: "sd2.5-满血-301010", want: generation.KindImage},
		{id: "sd-fast-720-a", want: generation.KindImage},
		{id: "满血-480p", want: generation.KindImage},
	}

	for _, test := range tests {
		t.Run(test.id, func(t *testing.T) {
			// 上游三家字段都写成 chat，模拟最坏情况。
			got := classifyDiscoveredKind(test.id, "chat", []string{"text"}, []string{"openai-chat"}, "")
			if got != test.want {
				t.Fatalf("classifyDiscoveredKind(%q) = %q, 期望 %q", test.id, got, test.want)
			}
		})
	}
}

// TestClassifyDiscoveredKindKeepsRealTextModels 保证修复没把真正的文本模型误伤。
func TestClassifyDiscoveredKindKeepsRealTextModels(t *testing.T) {
	for _, id := range []string{"deepseek-v4.1-flash", "gpt-image-2.5-flare", "claude-sonnet-4", "glm-5.2"} {
		want := generation.KindText
		if id == "gpt-image-2.5-flare" {
			want = generation.KindImage
		}
		if got := classifyDiscoveredKind(id, "chat", []string{"text"}, nil, ""); got != want {
			t.Fatalf("classifyDiscoveredKind(%q) = %q, 期望 %q", id, got, want)
		}
	}
}

func TestDiscoveredResponsesEndpointKeepsDeclaredProtocol(t *testing.T) {
	model := discoveredModel(map[string]any{"id": "codex-auto-review", "supported_endpoint_types": []any{"openai/responses"}}, custom.Chat)
	if model.Kind != generation.KindText || model.Protocol != custom.Responses {
		t.Fatalf("explicit response endpoint lost to fallback: kind=%s protocol=%s", model.Kind, model.Protocol)
	}
}
