package settings

import (
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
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
			name:         "category 是 chat 但名字是视频模型（token6688 写法）",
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
