package generation

import (
	"context"
	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/instructions/pkg/official"
	"net/http"
	"strings"
	"testing"
)

func TestValidateGenerationStoryboardTiming(t *testing.T) {
	video := coregeneration.ModelRoute{Kind: coregeneration.KindVideo}
	text := "## 段01 10s｜餐桌\n时长：10秒\n镜头1（0–4.5秒，中景）\n镜头2（4.5–10秒，中景）"
	cases := []struct {
		name    string
		payload generationMessageRequest
		route   coregeneration.ModelRoute
		valid   bool
	}{
		{"valid", generationMessageRequest{ResourceType: "storyboard", Prompt: text, Params: map[string]any{"duration": "10"}}, video, true},
		{"disabled", generationMessageRequest{ResourceType: "storyboard", Prompt: text, Params: map[string]any{"duration": 10, "durationEnabled": false}}, video, false},
		{"mismatch", generationMessageRequest{ResourceType: "storyboard", Prompt: text, Params: map[string]any{"duration": 11}}, video, false},
		{"explicit format", generationMessageRequest{Prompt: text, Params: map[string]any{"duration": 11}}, video, false},
		{"free text", generationMessageRequest{Prompt: "一张餐桌", Params: map[string]any{}}, video, true},
		{"image", generationMessageRequest{ResourceType: "storyboard", Prompt: text}, coregeneration.ModelRoute{Kind: coregeneration.KindImage}, true},
		/*
		 * 弹窗提示词只放段正文，段标题由界面单独展示；段契约（标题时长）来自
		 * 文档 section 的标题行，校验补充使用，不要求用户把标题抄进正文。
		 */
		{
			"document heading supplies the segment title",
			generationMessageRequest{
				ResourceType:           "storyboard",
				Prompt:                 "景别：近景\n时长：4秒\n动作：她进门。",
				DocumentSectionHeading: "## 镜01 4s｜檐雨·上弦",
				Params:                 map[string]any{"duration": 4},
			},
			video,
			true,
		},
		{
			"edited body is still checked against the document title",
			generationMessageRequest{
				ResourceType:           "storyboard",
				Prompt:                 "景别：近景\n时长：6秒",
				DocumentSectionHeading: "## 镜01 4s｜檐雨·上弦",
				Params:                 map[string]any{"duration": 4},
			},
			video,
			false,
		},
		{
			"prompt heading is never doubled",
			generationMessageRequest{
				ResourceType:           "storyboard",
				Prompt:                 text,
				DocumentSectionHeading: "## 镜01 4s｜檐雨·上弦",
				Params:                 map[string]any{"duration": 10},
			},
			video,
			true,
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			err := validateGenerationStoryboardTiming(c.payload, c.route)
			if (err == nil) != c.valid {
				t.Fatalf("error = %v", err)
			}
		})
	}
}

func TestStoryboardTimingRejectsBeforeOrdinaryOptimizedBatchAndRetry(t *testing.T) {
	workflow, store := newGenerationBatchTestWorkflow(t)
	prompt := "## 段01 10.5s｜桌\n时长：10.5秒\n镜头1（0–10.5秒，中景）"
	payload := GenerationMessageRequest{Kind: "video", RouteID: coregeneration.RouteDMXSeedance20Fast, ResourceType: "storyboard", Prompt: prompt, Params: map[string]any{"duration": 10}}
	if _, status, err := workflow.CreateGenerationMessage(context.Background(), payload); status != http.StatusBadRequest || err == nil {
		t.Fatalf("ordinary status=%d err=%v", status, err)
	}
	payload.PromptOptimization = &GenerationPromptOptimizationRequest{ReferencePrompt: "清晰", Executor: "codex"}
	if _, status, err := workflow.CreatePromptOptimizedGenerationMessage(context.Background(), payload); status != http.StatusBadRequest || err == nil {
		t.Fatalf("optimize status=%d err=%v", status, err)
	}
	payload.PromptOptimization = nil
	batch, status, err := workflow.CreateGenerationBatch(context.Background(), GenerationBatchRequest{Items: []GenerationBatchItemRequest{{ID: "bad", Request: payload}}})
	if err != nil || status != http.StatusOK || batch.Accepted != 1 {
		t.Fatalf("batch status=%d err=%v result=%+v", status, err, batch)
	}
	/*
	 * 异步批次把分镜时长校验放在执行阶段：受理只做一次写库，所以这里不再
	 * 立即得到 failed，而是等执行器跑完后由子项报错。校验本身仍然存在，
	 * 只是失败通过批次进度可见。
	 */
	settled := waitForGenerationBatchSettled(t, workflow, batch.ID)
	if settled.Items[0].Status != generationBatchItemFailed || !strings.Contains(settled.Items[0].Error, "时长") {
		t.Fatalf("settled=%+v, want the storyboard timing rejection on the item", settled)
	}
	task := GenerationTaskRecord{ID: "bad-storyboard-retry", Kind: "video", RouteID: payload.RouteID, ResourceType: "storyboard", Prompt: prompt, Params: payload.Params, Status: "failed"}
	if err := store.Upsert(task); err != nil {
		t.Fatal(err)
	}
	if _, status, err := workflow.RetryGenerationTask(context.Background(), task.ID); status != http.StatusBadRequest || err == nil {
		t.Fatalf("retry status=%d err=%v", status, err)
	}
}

func TestStoryboardOptimizationKeepsTimingInstruction(t *testing.T) {
	params := promptOptimizationParamsForMedia(nil, GenerationMessageRequest{ResourceType: "storyboard"})
	instruction, _ := params["system_instruction"].(string)
	if !strings.Contains(instruction, "视频提示词优化助手") {
		t.Fatalf("instruction = %q, want the video template as the storyboard base", instruction)
	}
	if !strings.Contains(instruction, "结构字段不能丢") || !strings.Contains(instruction, "时长") {
		t.Fatalf("instruction = %q, want the video template's structure and timing rules", instruction)
	}
	// 分镜走视频模板，不能再混入出图模板的多视图硬约束。
	if strings.Contains(instruction, "数量与版面") || strings.Contains(instruction, "身体视图不画头") {
		t.Fatalf("instruction = %q, want no image-only hard constraints", instruction)
	}
	if strings.Contains(instruction, "只改写唯一的「动作」字段") {
		t.Fatalf("instruction = %q, the assistant's own rules must not be rewritten", instruction)
	}
}

// 视频生成用独立的优化提示词：做镜头级润色，口径与技能包一致，不是出图的多视图提示词。
func TestVideoOptimizationUsesVideoOnlyInstruction(t *testing.T) {
	videoParams := promptOptimizationParamsForMedia(nil, GenerationMessageRequest{Kind: "video"})
	videoInstruction, _ := videoParams["system_instruction"].(string)
	if videoInstruction != videoPromptOptimizationSystemInstruction() {
		t.Fatalf("video instruction = %q, want the video template", videoInstruction)
	}
	for _, want := range []string{
		"视频提示词优化助手", "结构字段不能丢", "时长", "优化台词语义", "空间锚点", "上一镜", "声线",
		"气声", "压着嗓子", "重音", "尾音", "说话人", "画外声", "混响", "环境声", "跨镜", "器物材质",
	} {
		if !strings.Contains(videoInstruction, want) {
			t.Fatalf("video instruction misses %q", want)
		}
	}
	// 出图相关的写法、固定字数要求，以及把情绪一律替换掉的配方句，都不该出现在视频提示词里。
	for _, unwanted := range []string{"多视图", "白底", "三视图", "不少于 300 个字", "不写情绪标签", "改成“压着嗓子说话”"} {
		if strings.Contains(videoInstruction, unwanted) {
			t.Fatalf("video instruction contains image-only wording %q", unwanted)
		}
	}

	imageParams := promptOptimizationParamsForMedia(nil, GenerationMessageRequest{Kind: "image"})
	imageInstruction, _ := imageParams["system_instruction"].(string)
	if imageInstruction != promptOptimizationSystemInstruction() {
		t.Fatalf("image instruction = %q, want the shared assistant template", imageInstruction)
	}
	if strings.Contains(imageInstruction, "视频提示词优化助手") {
		t.Fatalf("image instruction = %q, want no video wording", imageInstruction)
	}
}

// 代码里的兜底文案必须与官方资产逐字一致，否则清理数据库后行为会变。
func TestVideoOptimizationFallbackMatchesOfficialAsset(t *testing.T) {
	instruction, err := official.InstructionByID(context.Background(), videoPromptOptimizationTemplateID)
	if err != nil {
		t.Fatalf("InstructionByID(%q) error = %v", videoPromptOptimizationTemplateID, err)
	}
	if got, want := strings.TrimSpace(instruction.Body), videoPromptOptimizationSystemInstructionText; got != want {
		t.Fatalf("official body and built-in fallback drifted apart: got %d chars, want %d chars", len(got), len(want))
	}
}
