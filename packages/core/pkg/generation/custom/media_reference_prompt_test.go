package custom

import (
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

func TestImageArrayPromptTemplateBindsMentionNamesToPositions(t *testing.T) {
	model := Model{
		ID: "relay-video", Kind: generation.KindVideo, Protocol: Videos, Generation: true,
		Capabilities: &Capabilities{Input: []string{"text", "image"}, Output: []generation.Kind{generation.KindVideo}},
		Wire: &Wire{ImagesField: "images", PromptReferenceTemplate: map[string]string{
			"image": "@{name} 对应第{index}张参考图。",
		}},
	}
	provider := &AsyncMediaProvider{Definition: mediaDefinition(model), Model: model}
	payload, err := provider.payload(generation.Request{
		Prompt: "@吴桂兰与@周芷娟在客厅",
		ReferenceMedia: []generation.ReferenceMedia{
			{Kind: generation.KindImage, URL: "https://example.com/old-1.png", ReferenceName: "吴桂兰"},
			{Kind: generation.KindImage, URL: "https://example.com/old-2.png", ReferenceName: "吴桂兰"},
			{Kind: generation.KindImage, URL: "https://example.com/young.png", ReferenceName: "周芷娟"},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	images, ok := payload["images"].([]string)
	if !ok || len(images) != 3 || images[0] != "https://example.com/old-1.png" || images[2] != "https://example.com/young.png" {
		t.Fatalf("reference image order lost: %#v", payload["images"])
	}
	prompt, _ := payload["prompt"].(string)
	for _, binding := range []string{"@吴桂兰 对应第1张参考图", "@吴桂兰 对应第2张参考图", "@周芷娟 对应第3张参考图"} {
		if !strings.Contains(prompt, binding) {
			t.Fatalf("prompt lost binding %q: %s", binding, prompt)
		}
	}
}
