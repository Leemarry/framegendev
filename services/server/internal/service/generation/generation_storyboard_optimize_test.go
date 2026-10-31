package generation

import (
	"context"
	"path/filepath"
	"strings"
	"testing"

	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
	"github.com/mediago-dev/mediago-drama/services/server/internal/testutil"
)

const storyboardOptimizeTestShots = `<!-- section-id: section-1 -->
## 镜01 4s｜檐雨·上弦
景别：中景
视角：平视
运镜：固定
时长：4秒
动作：她站在门槛外，抬手拂去肩上的雨。
台词：无台词
场景：老宅门口
空间锚点：门在画左
在场角色：她
画外声音：雨声
空间起点：她=门外
道具起点：无
衔接：起段
空间终点：她=门外
道具终点：无
画幅：9:16
光线：冷灰
参考用途：角色参考

<!-- section-id: section-2 -->
## 镜02 4s｜风铃响·她进门
景别：中景
视角：平视
运镜：固定
时长：4秒
动作：她推门进来，停在门槛上。
台词：无台词
场景：老宅堂屋
空间锚点：门在画左，八仙桌在画右
在场角色：她
画外声音：风铃
空间起点：她=门外
道具起点：无
衔接：连续
空间终点：她=门槛内
道具终点：无
画幅：9:16
光线：午后侧光
参考用途：角色参考`

const storyboardOptimizeTestCurrentAction = "她推门进来，停在门槛上。"

func newStoryboardOptimizationTestWorkflow(t *testing.T) (*GenerationService, *repository.GenerationPromptOptimizationRepository) {
	t.Helper()
	db, err := repository.OpenWorkspaceDB(filepath.Join(t.TempDir(), "workspace.db"))
	testutil.CloseDB(t, db)
	if err != nil {
		t.Fatalf("OpenWorkspaceDB() error = %v", err)
	}
	workflow := NewGenerationService(nil, nil, nil)
	workflow.SetDocumentResolver(fakeGenerationDocumentResolver{
		documents: map[string]mediamcp.WorkspaceDocument{
			"doc-storyboard": {
				ID:       "doc-storyboard",
				Category: "storyboard",
				Content:  storyboardOptimizeTestShots,
			},
		},
	})
	repo := repository.NewGenerationPromptOptimizationRepositoryFromDB(db)
	workflow.SetPromptOptimizations(repo)
	return workflow, repo
}

func seedStoryboardPreviousOptimization(t *testing.T, repo *repository.GenerationPromptOptimizationRepository) {
	t.Helper()
	err := repo.CreateGenerationPromptOptimization(context.Background(), domain.GenerationPromptOptimizationModel{
		ID:                "generation-previous",
		ProjectID:         "project-a",
		DocumentID:        "doc-storyboard",
		SectionID:         "section-1",
		SectionTitle:      "镜01 4s｜檐雨·上弦",
		OriginalMarkdown:  "## 镜01 4s｜檐雨·上弦\n时长：4秒\n动作：原动作",
		OptimizedMarkdown: "## 镜01 4s｜檐雨·上弦\n时长：4秒\n动作：已保存的优化动作",
		OptimizedAction:   "已保存的优化动作",
		Origin:            "panel",
	})
	if err != nil {
		t.Fatalf("seeding previous optimization: %v", err)
	}
}

func storyboardOptimizationTestPayload(source string) generationMessageRequest {
	return generationMessageRequest{
		Kind:         string(coregeneration.KindText),
		ProjectID:    "project-a",
		CapabilityID: "storyboard",
		DocumentContext: &GenerationDocumentContext{
			ProjectID:  "project-a",
			DocumentID: "doc-storyboard",
			SectionID:  "section-2",
		},
		Prompt: source,
	}
}

func TestPrepareTextPromptOptimizationComposesServerPromptForStoryboardVideo(t *testing.T) {
	workflow, repo := newStoryboardOptimizationTestWorkflow(t)
	seedStoryboardPreviousOptimization(t, repo)

	source := strings.Join([]string{
		"景别：中景",
		"视角：平视",
		"运镜：固定",
		"时长：4秒",
		"动作：" + storyboardOptimizeTestCurrentAction,
		"台词：无台词",
		"衔接：连续",
	}, "\n")
	payload := GenerationMessageRequest{
		ProjectID:    "project-a",
		CapabilityID: "storyboard",
		DocumentContext: &GenerationDocumentContext{
			ProjectID:  "project-a",
			DocumentID: "doc-storyboard",
			SectionID:  "section-2",
		},
		Prompt: source,
		PromptOptimization: &GenerationPromptOptimizationRequest{
			ReferencePrompt:       "电影感优化",
			TargetKind:            "video",
			ReferencePreviousShot: BoolPtr(true),
		},
	}

	status, err := workflow.prepareTextPromptOptimization(context.Background(), &payload)
	if err != nil || status != 200 {
		t.Fatalf("prepare status = %d, err = %v", status, err)
	}
	if payload.PromptOptimization != nil {
		t.Fatal("PromptOptimization = non-nil, want it consumed by the server")
	}
	if payload.PromptOptimizationMeta == nil || !payload.PromptOptimizationMeta.Storyboard {
		t.Fatalf("meta = %+v, want a storyboard optimization", payload.PromptOptimizationMeta)
	}
	if payload.ProjectID != "project-a" || payload.DocumentID != "doc-storyboard" || payload.SectionID != "section-2" {
		t.Fatalf("ids = %q/%q/%q, want document context ids", payload.ProjectID, payload.DocumentID, payload.SectionID)
	}
	for _, part := range []string{
		"优化 prompt：\n电影感优化",
		"上一段剧情参考（上一个镜头的历史内容，仅用于衔接）：",
		"已保存的优化动作",
		"用户的输入：\n" + source,
	} {
		if !strings.Contains(payload.Prompt, part) {
			t.Fatalf("prompt = %q, want %q", payload.Prompt, part)
		}
	}
	if count := strings.Count(payload.Prompt, "用户的输入："); count != 1 {
		t.Fatalf("prompt has %d input sections, want exactly one", count)
	}
	instruction, _ := payload.Params["system_instruction"].(string)
	if !strings.Contains(instruction, "视频提示词优化助手") ||
		!strings.Contains(instruction, "结构字段不能丢") {
		t.Fatalf("system instruction = %q, want the video template's own rules", instruction)
	}
	if strings.Contains(instruction, "只改写唯一的「动作」字段") {
		t.Fatalf("system instruction = %q, the assistant's own rules must not be rewritten", instruction)
	}
	if strings.Contains(instruction, "数量与版面") {
		t.Fatalf("system instruction = %q, want no image-only hard constraints", instruction)
	}
}

func TestBuildPromptOptimizationMetaUsesSavedPreviousShot(t *testing.T) {
	workflow, repo := newStoryboardOptimizationTestWorkflow(t)
	seedStoryboardPreviousOptimization(t, repo)

	source := "景别：中景\n动作：" + storyboardOptimizeTestCurrentAction + "\n衔接：连续\n时长：4秒"
	payload := storyboardOptimizationTestPayload(source)
	meta := workflow.buildPromptOptimizationMeta(
		context.Background(),
		&payload,
		&GenerationPromptOptimizationRequest{TargetKind: "video"},
		source,
		promptOptimizationOriginPanel,
	)
	if meta == nil {
		t.Fatal("meta = nil, want a storyboard optimization")
	}
	if !meta.Storyboard || meta.SectionID != "section-2" || meta.SectionTitle != "镜02 4s｜风铃响·她进门" {
		t.Fatalf("meta = %+v, want the current storyboard section", meta)
	}
	if !strings.Contains(meta.Original, "## 镜02 4s｜风铃响·她进门") || !strings.Contains(meta.Original, "时长：4秒") {
		t.Fatalf("original = %q, want the full H2 section", meta.Original)
	}
	if meta.PreviousSectionID != "section-1" {
		t.Fatalf("previous section = %q, want section-1", meta.PreviousSectionID)
	}
	if !strings.Contains(meta.PreviousContext, "优化前原文") ||
		!strings.Contains(meta.PreviousContext, "已保存的优化动作") {
		t.Fatalf("previous context = %q, want saved original and optimized", meta.PreviousContext)
	}
	if payload.DocumentID != "doc-storyboard" || payload.SectionID != "section-2" {
		t.Fatalf("payload ids = %q/%q, want document context ids", payload.DocumentID, payload.SectionID)
	}
}

func TestBuildPromptOptimizationMetaSkipsPreviousShot(t *testing.T) {
	tests := []struct {
		name      string
		reference *bool
		content   string
		sectionID string
	}{
		{
			name:      "toggle off",
			reference: BoolPtr(false),
			content:   storyboardOptimizeTestShots,
			sectionID: "section-2",
		},
		{
			name:      "scene change",
			content:   strings.Replace(storyboardOptimizeTestShots, "衔接：连续", "衔接：换场", 1),
			sectionID: "section-2",
		},
		{
			name:      "first shot",
			content:   storyboardOptimizeTestShots,
			sectionID: "section-1",
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			workflow, repo := newStoryboardOptimizationTestWorkflow(t)
			seedStoryboardPreviousOptimization(t, repo)
			workflow.SetDocumentResolver(fakeGenerationDocumentResolver{
				documents: map[string]mediamcp.WorkspaceDocument{
					"doc-storyboard": {ID: "doc-storyboard", Category: "storyboard", Content: test.content},
				},
			})
			payload := storyboardOptimizationTestPayload("衔接：连续")
			payload.DocumentContext.SectionID = test.sectionID
			meta := workflow.buildPromptOptimizationMeta(
				context.Background(),
				&payload,
				&GenerationPromptOptimizationRequest{TargetKind: "video", ReferencePreviousShot: test.reference},
				payload.Prompt,
				promptOptimizationOriginPanel,
			)
			if meta == nil {
				t.Fatal("meta = nil, want a storyboard optimization")
			}
			if meta.PreviousSectionID != "" || meta.PreviousContext != "" {
				t.Fatalf("previous = %+v, want no previous context", meta)
			}
		})
	}
}

func TestFinalizeStoryboardOptimizationKeepsFullOutputAndSavesSnapshot(t *testing.T) {
	workflow, repo := newStoryboardOptimizationTestWorkflow(t)
	source := strings.Replace(storyboardOptimizeTestShots, "<!-- section-id: section-1 -->", "", 1)
	source = strings.TrimSpace(strings.Split(source, "<!-- section-id: section-2 -->")[1])
	body := strings.TrimSpace(strings.SplitN(source, "\n", 2)[1])
	meta := &GenerationPromptOptimizationMeta{
		Storyboard:     true,
		Source:         body,
		Original:       source,
		SectionHeading: "## 镜02 4s｜风铃响·她进门",
		ProjectID:      "project-a",
		DocumentID:     "doc-storyboard",
		SectionID:      "section-2",
		SectionTitle:   "镜02 4s｜风铃响·她进门",
		Origin:         promptOptimizationOriginPanel,
	}

	optimized, err := workflow.finalizeStoryboardOptimization(
		context.Background(),
		meta,
		"generation-opt-1",
		"## 镜02 4s｜风铃响·她进门\n景别：中景\n时长：4秒\n动作：她侧身进门，手指扣住门框。\n台词：无台词\n光线：门侧天光更亮。",
	)
	if err != nil {
		t.Fatal(err)
	}
	// 面板编辑的是 section 正文，助手返回完整段时只去掉首行标题，内容和规则保持助手原样。
	if strings.HasPrefix(optimized, "#") {
		t.Fatalf("optimized = %q, want the body without a heading", optimized)
	}
	if !strings.Contains(optimized, "动作：她侧身进门，手指扣住门框。") ||
		!strings.Contains(optimized, "光线：门侧天光更亮。") {
		t.Fatalf("optimized = %q, want the assistant's full output", optimized)
	}

	saved, err := repo.LatestGenerationPromptOptimization(
		context.Background(), "project-a", "doc-storyboard", "section-2",
	)
	if err != nil {
		t.Fatalf("LatestGenerationPromptOptimization() error = %v", err)
	}
	if saved.ID != "generation-opt-1" || saved.OptimizedAction != "她侧身进门，手指扣住门框。" {
		t.Fatalf("saved = %+v, want the optimized snapshot", saved)
	}
	if !strings.HasPrefix(saved.OptimizedMarkdown, "## 镜02 4s｜风铃响·她进门") ||
		!strings.Contains(saved.OptimizedMarkdown, "光线：门侧天光更亮。") {
		t.Fatalf("optimized = %q, want the heading restored and the full output kept", saved.OptimizedMarkdown)
	}
	if saved.OriginalMarkdown != source {
		t.Fatalf("original = %q, want the original source", saved.OriginalMarkdown)
	}
}

func TestFinalizeStoryboardOptimizationReturnsFullOutputForFullSource(t *testing.T) {
	workflow, _ := newStoryboardOptimizationTestWorkflow(t)
	source := "## 镜02 4s｜风铃响·她进门\n景别：中景\n时长：4秒\n动作：原动作"
	meta := &GenerationPromptOptimizationMeta{
		Storyboard: true,
		Source:     source,
		Original:   source,
		ProjectID:  "project-a",
		DocumentID: "doc-storyboard",
		SectionID:  "section-2",
	}
	optimized, err := workflow.finalizeStoryboardOptimization(
		context.Background(),
		meta,
		"generation-opt-full",
		"## 镜02 4s｜风铃响·她进门\n景别：中景\n时长：4秒\n动作：原动作，手停在门框上。",
	)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(optimized, "## 镜02 4s｜风铃响·她进门") ||
		!strings.Contains(optimized, "动作：原动作，手停在门框上。") {
		t.Fatalf("optimized = %q, want the full optimized segment", optimized)
	}
}

func TestFinalizeStoryboardOptimizationDoesNotSaveEmptyOutput(t *testing.T) {
	workflow, repo := newStoryboardOptimizationTestWorkflow(t)
	meta := &GenerationPromptOptimizationMeta{
		Storyboard: true,
		Source:     "景别：中景\n时长：4秒\n动作：原动作",
		Original:   "## 镜02 4s｜风铃响·她进门\n景别：中景\n时长：4秒\n动作：原动作",
		ProjectID:  "project-a",
		DocumentID: "doc-storyboard",
		SectionID:  "section-2",
	}
	if got, err := workflow.finalizeStoryboardOptimization(context.Background(), meta, "generation-opt-empty", "   "); err != nil || strings.TrimSpace(got) != "" {
		t.Fatalf("finalize(empty) = %q, want an empty result", got)
	}
	if _, err := repo.LatestGenerationPromptOptimization(context.Background(), "project-a", "doc-storyboard", "section-2"); err == nil {
		t.Fatal("snapshot was saved for an empty output")
	}
}

func TestFinalizeStoryboardOptimizationReportsStorageFailure(t *testing.T) {
	workflow := &GenerationService{}
	meta := &GenerationPromptOptimizationMeta{Storyboard: true, Source: "动作：推门", Original: "动作：推门"}
	if result, err := workflow.finalizeStoryboardOptimization(context.Background(), meta, "task", "动作：缓慢推门"); err == nil || result != "" {
		t.Fatalf("finalize without storage = %q, %v; want an error and no replacement", result, err)
	}
}

func TestPromptOptimizationHistoryForDocumentAndSession(t *testing.T) {
	workflow, _ := newStoryboardOptimizationTestWorkflow(t)
	ctx := context.Background()
	document := &GenerationMessageRequest{Kind: "text", ProjectID: "project-a", DocumentContext: &GenerationDocumentContext{ProjectID: "project-a", DocumentID: "doc-storyboard", SectionID: "section-2"}}
	for _, kind := range []string{"image", "video"} {
		meta := workflow.buildPromptOptimizationMeta(ctx, document, &GenerationPromptOptimizationRequest{TargetKind: kind}, "动作：原内容", promptOptimizationOriginPanel)
		if meta == nil {
			t.Fatalf("%s document metadata is nil", kind)
		}
		if _, err := workflow.finalizeStoryboardOptimization(ctx, meta, "task-"+kind, "动作：优化内容"); err != nil {
			t.Fatalf("save %s: %v", kind, err)
		}
	}
	for _, kind := range []string{"image", "video"} {
		history, err := workflow.ListPromptOptimizationHistory(ctx, "project-a", "doc-storyboard", "section-2", "", kind)
		if err != nil || len(history.Snapshots) != 1 || history.Snapshots[0].ID != "task-"+kind || history.Snapshots[0].SourcePrompt != "动作：原内容" {
			t.Fatalf("%s history = %+v, err=%v", kind, history, err)
		}
	}
	sessionMeta := workflow.buildPromptOptimizationMeta(ctx, &GenerationMessageRequest{Kind: "text"}, &GenerationPromptOptimizationRequest{TargetKind: "video", HistorySessionID: "session-a"}, "原提示词", promptOptimizationOriginPanel)
	if sessionMeta == nil {
		t.Fatal("session metadata is nil")
	}
	if _, err := workflow.finalizeStoryboardOptimization(ctx, sessionMeta, "task-session", "优化提示词"); err != nil {
		t.Fatal(err)
	}
	history, err := workflow.ListPromptOptimizationHistory(ctx, "", "", "", "session-a", "video")
	if err != nil || len(history.Snapshots) != 1 || history.Snapshots[0].OptimizedMarkdown != "优化提示词" {
		t.Fatalf("session history = %+v, err=%v", history, err)
	}
	other, err := workflow.ListPromptOptimizationHistory(ctx, "", "", "", "session-b", "video")
	if err != nil || len(other.Snapshots) != 0 {
		t.Fatalf("other session history = %+v, err=%v", other, err)
	}
}
