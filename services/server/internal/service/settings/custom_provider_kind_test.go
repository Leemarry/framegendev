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
			name:         "category 显式 text 优先于视频名字兜底",
			id:           "kling-v3",
			category:     "chat",
			capabilities: []string{"text"},
			want:         generation.KindText,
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
		{name: "category beats minimax H3 hint", id: "minimax-h3-933", category: "text", want: generation.KindText},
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

func TestDiscoveredResponsesEndpointKeepsDeclaredProtocol(t *testing.T) {
	model := discoveredModel(map[string]any{"id": "codex-auto-review", "supported_endpoint_types": []any{"openai/responses"}}, custom.Chat)
	if model.Kind != generation.KindText || model.Protocol != custom.Responses {
		t.Fatalf("explicit response endpoint lost to fallback: kind=%s protocol=%s", model.Kind, model.Protocol)
	}
}
