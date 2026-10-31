package generation

import (
	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
	"path/filepath"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
)

func TestMentionSelectedImageBindsWithoutMarkdownImage(t *testing.T) {
	db := filepath.Join(t.TempDir(), "settings.db")
	project := "identity-project"
	seedGenerationTaskProject(t, db, project)
	seedGenerationTaskAsset(t, db, "identity-base", "image", project)
	tasks := newTestGenerationTaskService(t, db, nil)
	if err := tasks.Upsert(GenerationTaskRecord{ID: "base-task", ProjectID: project, DocumentID: "characters", SectionID: "section_school", CapabilityID: "character", Kind: "image", Status: "completed", Assets: []GenerationAsset{{Kind: "image", AssetID: "identity-base", URL: "/api/v1/media-assets/identity-base/content", Selected: true}}}); err != nil {
		t.Fatal(err)
	}
	workflow := &GenerationService{generationTasks: tasks}
	workflow.SetDocumentResolver(fakeGenerationDocumentResolver{documents: map[string]mediamcp.WorkspaceDocument{"characters": {ID: "characters", Category: "character", Content: "<!-- section-id: section_school -->\n## 高中\n同一人物的基准\n<!-- section-id: section_adult -->\n## 成年\n@[高中](mention://characters/section_school)"}}})
	payload := generationMessageRequest{ProjectID: project, Kind: "image", DocumentContext: &GenerationDocumentContext{DocumentID: "characters", SectionID: "section_adult"}}
	if err := workflow.applyGenerationDocumentContext(&payload); err != nil {
		t.Fatal(err)
	}
	if len(payload.ReferenceAssetIDs) != 1 || payload.ReferenceAssetIDs[0] != "identity-base" {
		t.Fatalf("refs=%v", payload.ReferenceAssetIDs)
	}
}

func TestSceneBoardUsesSelectedBaseAndKeepsItsOwnPrompt(t *testing.T) {
	db := filepath.Join(t.TempDir(), "settings.db")
	project := "watch-shop"
	seedGenerationTaskProject(t, db, project)
	seedGenerationTaskAsset(t, db, "shop-base", "image", project)
	tasks := newTestGenerationTaskService(t, db, nil)
	if err := tasks.Upsert(GenerationTaskRecord{ID: "shop-task", ProjectID: project, DocumentID: "scenes", SectionID: "shop-base-section", CapabilityID: "scene", Kind: "image", Status: "completed", Assets: []GenerationAsset{{Kind: "image", AssetID: "shop-base", URL: "/api/v1/media-assets/shop-base/content", Selected: true}}}); err != nil {
		t.Fatal(err)
	}
	workflow := &GenerationService{generationTasks: tasks}
	workflow.SetDocumentResolver(fakeGenerationDocumentResolver{documents: map[string]mediamcp.WorkspaceDocument{"scenes": {
		ID: "scenes", Category: "scene", Content: strings.Join([]string{
			"<!-- section-id: shop-base-section -->", "## 修表店｜场景基准图", "后墙有抽屉柜，侧墙有货架，柜台朝向后墙。",
			"<!-- section-id: shop-board-section -->", "## 修表店｜多角度探索板", "@[修表店｜场景基准图](mention://scenes/shop-base-section?kind=section&category=scene)",
			"后墙有抽屉柜，侧墙有货架，柜台朝向后墙；各格记录机位和可见锚点。",
		}, "\n"),
	}}})
	payload := generationMessageRequest{ProjectID: project, Kind: "image", DocumentContext: &GenerationDocumentContext{DocumentID: "scenes", SectionID: "shop-board-section"}}
	if err := workflow.applyGenerationDocumentContext(&payload); err != nil {
		t.Fatal(err)
	}
	if len(payload.ReferenceAssetIDs) != 1 || payload.ReferenceAssetIDs[0] != "shop-base" {
		t.Fatalf("refs=%v, want selected base", payload.ReferenceAssetIDs)
	}
	combined := ApplyGenerationPromptSupplements(payload.Prompt, []GenerationPromptSupplementRequest{{ReferencePrompt: "按各格机位生成多角度探索板"}})
	for _, want := range []string{"后墙有抽屉柜", "柜台朝向后墙", "按各格机位生成多角度探索板"} {
		if !strings.Contains(combined, want) {
			t.Fatalf("combined prompt missing %q: %s", want, combined)
		}
	}
	if strings.Contains(combined, "不要拼贴") {
		t.Fatalf("board prompt contains single-image prohibition: %s", combined)
	}
}
func TestMentionUsesSectionReferenceGroupBeforeBodyImages(t *testing.T) {
	db := filepath.Join(t.TempDir(), "settings.db")
	project := "reference-project"
	seedGenerationTaskProject(t, db, project)
	seedGenerationTaskAsset(t, db, "ref-one", "image", project)
	seedGenerationTaskAsset(t, db, "ref-two", "image", project)
	tasks := newTestGenerationTaskService(t, db, nil)
	if err := tasks.repo.ReplaceProjectSectionReferenceImages(project, "characters", "section_school", []domain.ProjectSectionReferenceImageModel{
		{ID: "ref-row-two", ProjectID: project, DocumentID: "characters", SectionID: "section_school", AssetID: "ref-two", SortOrder: 1},
		{ID: "ref-row-one", ProjectID: project, DocumentID: "characters", SectionID: "section_school", AssetID: "ref-one", SortOrder: 0},
	}); err != nil {
		t.Fatal(err)
	}
	workflow := &GenerationService{generationTasks: tasks}
	workflow.SetDocumentResolver(fakeGenerationDocumentResolver{documents: map[string]mediamcp.WorkspaceDocument{
		"characters": {
			ID:       "characters",
			Category: "character",
			Content: strings.Join([]string{
				"<!-- section-id: section_school -->",
				"## 高中",
				"![正文图](/api/v1/media-assets/body-image/content)",
				"<!-- section-id: section_adult -->",
				"## 成年",
				"@[高中](mention://characters/section_school)",
			}, "\n"),
		},
	}})

	ids, urls, err := workflow.resolveDocumentMentionImages(project,
		"@[高中](mention://characters/section_school)", true)
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(ids, ","); got != "ref-one,ref-two" {
		t.Fatalf("reference asset ids = %q, want ref-one,ref-two", got)
	}
	if len(urls) != 0 {
		t.Fatalf("reference urls = %v, want none", urls)
	}
}

func TestMissingReferenceImageBlocksMediaButNotTextReference(t *testing.T) {
	w := NewGenerationService(nil, nil, nil)
	w.SetDocumentResolver(fakeGenerationDocumentResolver{documents: map[string]mediamcp.WorkspaceDocument{"characters": {ID: "characters", Category: "character", Content: "<!-- section-id: section_school -->\n## 高中\n只有文字"}}})
	md := "@[高中](mention://characters/section_school)"
	if _, _, err := w.resolveDocumentMentionImages("project", md, false); err != nil {
		t.Fatal(err)
	}
	if _, _, err := w.resolveDocumentMentionImages("project", md, true); err == nil || !strings.Contains(err.Error(), "no selected") {
		t.Fatalf("err=%v", err)
	}
}

func TestMentionResolvesStaleSectionIDByTitle(t *testing.T) {
	db := filepath.Join(t.TempDir(), "settings.db")
	project := "stale-mention-project"
	seedGenerationTaskProject(t, db, project)
	seedGenerationTaskAsset(t, db, "zhou-image", "image", project)
	tasks := newTestGenerationTaskService(t, db, nil)
	if err := tasks.Upsert(GenerationTaskRecord{
		ID:           "zhou-task",
		ProjectID:    project,
		DocumentID:   "characters",
		SectionID:    "section_current",
		CapabilityID: "character",
		Kind:         "image",
		Status:       "completed",
		Assets: []GenerationAsset{{
			Kind:     "image",
			AssetID:  "zhou-image",
			URL:      "/api/v1/media-assets/zhou-image/content",
			Selected: true,
		}},
	}); err != nil {
		t.Fatal(err)
	}
	workflow := &GenerationService{generationTasks: tasks}
	workflow.SetDocumentResolver(fakeGenerationDocumentResolver{documents: map[string]mediamcp.WorkspaceDocument{
		"characters": {
			ID:       "characters",
			Category: "character",
			Content: strings.Join([]string{
				"<!-- section-id: section_current -->",
				"## 周正华",
				"38 岁。",
				"<!-- section-id: section_other -->",
				"## 周正娟",
				"26 岁。",
			}, "\n"),
		},
	}})

	ids, urls, err := workflow.resolveDocumentMentionImages(
		project,
		"@[周正华](mention://characters/section_stale)",
		true,
	)
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(ids, ","); got != "zhou-image" {
		t.Fatalf("reference asset ids = %q, want zhou-image", got)
	}
	if len(urls) != 0 {
		t.Fatalf("reference urls = %v, want none", urls)
	}
}
