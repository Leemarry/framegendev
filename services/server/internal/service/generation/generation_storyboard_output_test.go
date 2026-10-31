package generation

import (
	"strings"
	"testing"
)

func TestMergeStoryboardChanges(t *testing.T) {
	source := "景别：中景\r\n时长：4秒\r\n动作：她推门。\r\n台词：顾晚：你好。\r\n音色：柔和\r\n未知：保留"
	meta := &GenerationPromptOptimizationMeta{Storyboard: true, Source: source}
	for _, tc := range []struct {
		name      string
		raw       string
		want      string
		wantError bool
	}{
		{"fields", `{"changes":[{"line":3,"value":"她缓慢推门。"},{"line":4,"value":"顾晚：您好。"},{"line":5,"value":"压低声线"}],"conflict":""}`, "景别：中景\r\n时长：4秒\r\n动作：她缓慢推门。\r\n台词：顾晚：您好。\r\n音色：压低声线\r\n未知：保留", false},
		{"fixed duration", `{"changes":[{"line":2,"value":"5秒"}],"conflict":""}`, "", true},
		{"unknown field", `{"changes":[{"line":6,"value":"其他"}],"conflict":""}`, "", true},
		{"multiline details", `{"changes":[{"line":3,"value":"她缓缓推门。\n门扇向内打开，她停在门口。"},{"line":4,"value":"顾晚：您好。"}],"conflict":""}`, "景别：中景\r\n时长：4秒\r\n动作：她缓缓推门。\r\n门扇向内打开，她停在门口。\r\n台词：顾晚：您好。\r\n音色：柔和\r\n未知：保留", false},
		{"injected field", `{"changes":[{"line":3,"value":"推门\n时长：8秒"}],"conflict":""}`, "", true},
		{"conflict", `{"changes":[],"conflict":"位置无法衔接"}`, "", true},
		{"not json", "一段散文", "", true},
		{"trailing json", `{"changes":[],"conflict":""}{}`, "", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := mergeStoryboardChanges(meta, tc.raw)
			if (err != nil) != tc.wantError || got != tc.want {
				t.Fatalf("merge = %q, %v; want %q, error=%v", got, err, tc.want, tc.wantError)
			}
		})
	}
}

func TestStoryboardOptimizationPromptListsEditableLines(t *testing.T) {
	meta := &GenerationPromptOptimizationMeta{
		Storyboard: true,
		Source:     "景别：近景\n时长：4秒\n动作：放表\n台词：师傅，你敢修吗？\n演法：平静\n私有字段：保留",
	}
	prompt := storyboardOptimizationPrompt("原请求", meta)
	for _, want := range []string{"原请求", "第3行：动作", "第4行：台词", "第5行：演法", `"changes"`, `"conflict"`} {
		if !strings.Contains(prompt, want) {
			t.Fatalf("prompt missing %q", want)
		}
	}
	if strings.Contains(prompt, "第2行：时长") || strings.Contains(prompt, "第6行：私有字段") {
		t.Fatalf("prompt listed protected fields: %s", prompt)
	}
}

func TestMergeStoryboardChangesEnrichesExistingLighting(t *testing.T) {
	source := "时长：4秒\n光线：门侧天光\n空间起点：柜台后坐\n未知：保留"
	meta := &GenerationPromptOptimizationMeta{Storyboard: true, Source: source}
	output := `{"changes":[{"line":2,"value":"门侧天光照在玻璃柜面。\n人物背向门口的一侧保留柔和阴影。"}],"conflict":""}`
	got, err := mergeStoryboardChanges(meta, output)
	want := "时长：4秒\n光线：门侧天光照在玻璃柜面。\n人物背向门口的一侧保留柔和阴影。\n空间起点：柜台后坐\n未知：保留"
	if err != nil || got != want {
		t.Fatalf("merge = %q, %v; want %q", got, err, want)
	}
}

func TestPreviousShotContextKeepsLongOptimizedResult(t *testing.T) {
	original := strings.Repeat("原", 3000)
	optimized := "空间终点：柜台后坐着"
	got := buildPreviousShotContext("镜01", original, optimized)
	if !strings.Contains(got, original) || !strings.Contains(got, optimized) {
		t.Fatal("previous shot context dropped the original or optimized result")
	}
}

func TestVideoPromptOptimizationReferenceIsOptional(t *testing.T) {
	if err := ValidateGenerationPromptOptimizationRequest(&GenerationPromptOptimizationRequest{TargetKind: "video"}); err != nil {
		t.Fatalf("video optimization without reference: %v", err)
	}
	if err := ValidateGenerationPromptOptimizationRequest(&GenerationPromptOptimizationRequest{TargetKind: "image"}); err == nil {
		t.Fatal("image optimization without reference should still be rejected")
	}
}
