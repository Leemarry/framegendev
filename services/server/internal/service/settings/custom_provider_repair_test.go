package settings

import (
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/custom"
)

// TestRepairDiscoveredModelKindsFixesStoredTextModels 覆盖存量配置的修复。
//
// 背景：lingdongapi 的 17 个出图/出片模型曾被写成 kind:"text"，这些记录已经
// 落进用户配置，只改判定函数不会让它们自己变好。这里验证读取时的修复能纠正
// 类型，同时不碰 id、参考图上限等用户自己配的字段。
func TestRepairDiscoveredModelKindsFixesStoredTextModels(t *testing.T) {
	models := []custom.Model{
		{ID: "cvk-2.5-1080", Kind: generation.KindText, Protocol: custom.Chat},
		{ID: "sd-2.5-720-v3", Kind: generation.KindText, Protocol: custom.Chat},
		{ID: "deepseek-v4.1-flash", Kind: generation.KindText, Protocol: custom.Chat},
		{ID: "gpt-image-2.5-flare", Kind: generation.KindImage, Protocol: custom.Images, MaxReferenceImages: 16},
		{ID: "some-opaque-model", Kind: generation.KindText, Protocol: custom.Chat},
	}

	repaired := repairDiscoveredModelKinds(models)

	want := map[string]generation.Kind{
		"cvk-2.5-1080":        generation.KindVideo,
		"sd-2.5-720-v3":       generation.KindImage,
		"deepseek-v4.1-flash": generation.KindText,
		"gpt-image-2.5-flare": generation.KindImage,
		"some-opaque-model":   generation.KindText,
	}
	for _, model := range repaired {
		if model.Kind != want[model.ID] {
			t.Fatalf("%s kind = %q, 期望 %q", model.ID, model.Kind, want[model.ID])
		}
	}

	// 用户配置不能被修复顺手改掉。
	for _, model := range repaired {
		if model.ID == "gpt-image-2.5-flare" && model.MaxReferenceImages != 16 {
			t.Fatalf("repair dropped user config: %+v", model)
		}
	}
	// 无法判定的模型保持原值，不能猜成某个媒体类型。
	for _, model := range repaired {
		if model.ID == "some-opaque-model" && model.Protocol != custom.Chat {
			t.Fatalf("unknown model was rewritten: %+v", model)
		}
	}
}

// TestRepairDiscoveredModelKindsKeepsOriginalWhenNothingToFix 保证无修复时不复制切片。
func TestRepairDiscoveredModelKindsKeepsOriginalWhenNothingToFix(t *testing.T) {
	models := []custom.Model{
		{ID: "deepseek-v4.1-flash", Kind: generation.KindText, Protocol: custom.Chat},
		{ID: "gpt-image-2.5-flare", Kind: generation.KindImage, Protocol: custom.Images},
	}
	repaired := repairDiscoveredModelKinds(models)
	if len(repaired) != len(models) || repaired[0].Kind != generation.KindText {
		t.Fatalf("no-op repair changed the slice: %+v", repaired)
	}
}

// TestRepairDiscoveredModelKindsUpdatesProtocolGroup 确认协议分组跟着类型走，
// 否则路由仍会按 text 分组去发请求。
func TestRepairDiscoveredModelKindsUpdatesProtocolGroup(t *testing.T) {
	models := []custom.Model{{ID: "minimax-h3-1", Kind: generation.KindText, Protocol: custom.Chat}}
	repaired := repairDiscoveredModelKinds(models)
	if repaired[0].Kind != generation.KindVideo || repaired[0].Protocol != custom.Videos {
		t.Fatalf("video repair incomplete: %+v", repaired[0])
	}
	if repaired[0].ProtocolGroup != string(generation.KindVideo) {
		t.Fatalf("protocol group = %q, 期望 video", repaired[0].ProtocolGroup)
	}
}

// TestRepairDiscoveredModelKindsUpdatesOutputModalities 是本轮真正的修复点。
//
// Definition.RuntimeModels() 用 capabilities.output 展开路由：只改 Kind 而
// output 仍写 ["text"] 时，路由还是按 text 生成，第一次修复就是这样没生效的。
func TestRepairDiscoveredModelKindsUpdatesOutputModalities(t *testing.T) {
	models := []custom.Model{{
		ID:           "cvk-2.5-480",
		Kind:         generation.KindText,
		Protocol:     custom.Chat,
		Capabilities: &custom.Capabilities{Input: []string{"text"}, Output: []generation.Kind{generation.KindText}},
	}}

	repaired := repairDiscoveredModelKinds(models)
	if repaired[0].Kind != generation.KindVideo {
		t.Fatalf("kind = %q, 期望 video", repaired[0].Kind)
	}
	if len(repaired[0].Capabilities.Output) != 1 || repaired[0].Capabilities.Output[0] != generation.KindVideo {
		t.Fatalf("output = %v, 期望 [video]", repaired[0].Capabilities.Output)
	}
	// input 是「能接受什么」，不该被产物类型的修复改掉。
	if len(repaired[0].Capabilities.Input) != 1 || repaired[0].Capabilities.Input[0] != "text" {
		t.Fatalf("input was rewritten: %v", repaired[0].Capabilities.Input)
	}
}

// TestRepairDiscoveredModelKindsKeepsNilCapabilities 保证没有能力声明时不去造一个。
func TestRepairDiscoveredModelKindsKeepsNilCapabilities(t *testing.T) {
	models := []custom.Model{{ID: "sd-2.5-720-v3", Kind: generation.KindText, Protocol: custom.Chat}}
	repaired := repairDiscoveredModelKinds(models)
	if repaired[0].Kind != generation.KindImage {
		t.Fatalf("kind = %q, 期望 image", repaired[0].Kind)
	}
	if repaired[0].Capabilities != nil {
		t.Fatalf("invented capabilities: %+v", repaired[0].Capabilities)
	}
}
