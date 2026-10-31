package generation

import (
	"fmt"
	"path/filepath"
	"strings"
	"testing"

	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
)

func TestApplyGenerationDocumentContextResolvesMentionReferencesFromDocuments(t *testing.T) {
	mediaAssets := newTestMediaAssets(t, t.TempDir()+"/settings.db", t.TempDir())
	asset := savePNGReferenceAsset(t, mediaAssets, 320, 180)
	workflow := NewGenerationService(nil, nil, mediaAssets)
	storySectionID := createGenerationDocumentSectionBlockID("story-doc", 2, 1, "第 01 组")
	workflow.SetDocumentResolver(fakeGenerationDocumentResolver{
		documents: map[string]mediamcp.WorkspaceDocument{
			"story-doc": {
				ID: "story-doc",
				Content: strings.Join([]string{
					"# 第一集",
					"",
					"## 第 01 组",
					"",
					"**动作：** 林书彤看向陈远。",
					"",
					"**引用资源**：角色 @[林书彤](mention://character-doc/section_lin?kind=section&category=character)",
					"",
					"## 第 02 组",
					"",
					"动作：转身。",
				}, "\n"),
			},
			"character-doc": {
				ID: "character-doc",
				Content: strings.Join([]string{
					"<!-- section-id: section_lin -->",
					"## 林书彤",
					"",
					"21 岁女大学生。",
					"",
					"![林书彤图](" + asset.URL + ")",
				}, "\n"),
			},
		},
	})

	payload := generationMessageRequest{
		ProjectID: "project-a",
		Prompt:    "视频提示词",
		DocumentContext: &GenerationDocumentContext{
			ProjectID:  "project-a",
			DocumentID: "story-doc",
			SectionID:  storySectionID,
		},
	}
	if err := workflow.applyGenerationDocumentContext(&payload); err != nil {
		t.Fatalf("applyGenerationDocumentContext() error = %v", err)
	}
	if payload.SectionID != storySectionID {
		t.Fatalf("section id = %q, want %q", payload.SectionID, storySectionID)
	}
	if payload.DocumentID != "story-doc" {
		t.Fatalf("document id = %q, want story-doc", payload.DocumentID)
	}
	if len(payload.ReferenceAssetIDs) != 1 || payload.ReferenceAssetIDs[0] != asset.ID {
		t.Fatalf("reference asset ids = %#v, want %q", payload.ReferenceAssetIDs, asset.ID)
	}

	route, ok := coregeneration.FindRoute(coregeneration.RouteJimengSeedance20Fast)
	if !ok {
		t.Fatal("jimeng seedance route is missing")
	}
	references, err := workflow.resolveGenerationReferences(route, payload)
	if err != nil {
		t.Fatalf("resolveGenerationReferences() error = %v", err)
	}
	if len(references) != 1 || !strings.HasPrefix(references[0], "data:image/png;base64,") {
		t.Fatalf("references = %#v, want one data URI reference", references)
	}
}

func TestApplyGenerationDocumentContextFillsPromptAndAssetMention(t *testing.T) {
	workflow := NewGenerationService(nil, nil, nil)
	workflow.SetDocumentResolver(fakeGenerationDocumentResolver{
		documents: map[string]mediamcp.WorkspaceDocument{
			"story-doc": {
				ID: "story-doc",
				Content: strings.Join([]string{
					"# 第一集",
					"",
					"<!-- section-id: section_story -->",
					"## 第 01 组",
					"",
					"![占位](data:image/svg+xml;base64,placeholder)",
					"",
					"动作：陈远奔跑。",
					"",
					"**引用资源**：道具 @[添狗金金卡](asset://asset-card?kind=image)",
				}, "\n"),
			},
		},
	})

	payload := generationMessageRequest{
		ProjectID: "project-a",
		DocumentContext: &GenerationDocumentContext{
			DocumentID: "story-doc",
			SectionID:  "section_story",
		},
	}
	if err := workflow.applyGenerationDocumentContext(&payload); err != nil {
		t.Fatalf("applyGenerationDocumentContext() error = %v", err)
	}
	if !strings.Contains(payload.Prompt, "动作：陈远奔跑。") {
		t.Fatalf("prompt = %q, want document section body", payload.Prompt)
	}
	if strings.Contains(payload.Prompt, "data:image/svg+xml") {
		t.Fatalf("prompt = %q, want placeholder image stripped", payload.Prompt)
	}
	if len(payload.ReferenceAssetIDs) != 1 || payload.ReferenceAssetIDs[0] != "asset-card" {
		t.Fatalf("reference asset ids = %#v, want asset-card", payload.ReferenceAssetIDs)
	}
}

// TestApplyGenerationDocumentContextFillsSectionHeadingLine 记录分镜段契约的
// 来源：段标题行属于文档，客户端提示词只放正文，所以由文档上下文回填标题行。
func TestApplyGenerationDocumentContextFillsSectionHeadingLine(t *testing.T) {
	workflow := NewGenerationService(nil, nil, nil)
	workflow.SetDocumentResolver(fakeGenerationDocumentResolver{
		documents: map[string]mediamcp.WorkspaceDocument{
			"storyboard-doc": {
				ID:       "storyboard-doc",
				Category: "storyboard",
				Content: strings.Join([]string{
					"# 第一集分镜",
					"",
					"<!-- section-id: section_shot_01 -->",
					"## 镜01 4s｜檐雨·上弦",
					"",
					"景别：中近景",
					"时长：4秒",
					"",
					"## 镜02 4s｜风铃响·她进门",
					"",
					"景别：近景",
					"时长：4秒",
				}, "\n"),
			},
		},
	})

	payload := generationMessageRequest{
		ProjectID: "project-a",
		Prompt:    "景别：中近景\n时长：4秒",
		Params:    map[string]any{"duration": 4},
		DocumentContext: &GenerationDocumentContext{
			DocumentID: "storyboard-doc",
			SectionID:  "section_shot_01",
		},
	}
	if err := workflow.applyGenerationDocumentContext(&payload); err != nil {
		t.Fatalf("applyGenerationDocumentContext() error = %v", err)
	}
	if payload.DocumentSectionHeading != "## 镜01 4s｜檐雨·上弦" {
		t.Fatalf("section heading = %q, want the document heading line", payload.DocumentSectionHeading)
	}
	if err := validateGenerationStoryboardTiming(payload, coregeneration.ModelRoute{Kind: coregeneration.KindVideo}); err != nil {
		t.Fatalf("storyboard timing error = %v, want the document heading to satisfy it", err)
	}
}

func TestApplyGenerationDocumentContextUsesCurrentSectionBodyImage(t *testing.T) {
	workflow := NewGenerationService(nil, nil, nil)
	workflow.SetDocumentResolver(fakeGenerationDocumentResolver{
		documents: map[string]mediamcp.WorkspaceDocument{
			"story-doc": {
				ID:       "story-doc",
				Category: "character",
				Content: strings.Join([]string{
					"# 第一集",
					"",
					"<!-- section-id: section_story -->",
					"## 陈远",
					"",
					"![已选插图](/api/v1/media-assets/existing-image/content)",
					"",
					"形象定位：21岁男性大三学生。",
				}, "\n"),
			},
		},
	})

	payload := generationMessageRequest{
		ProjectID: "project-a",
		Prompt:    "重新生成角色视觉素材。",
		DocumentContext: &GenerationDocumentContext{
			DocumentID: "story-doc",
			SectionID:  "section_story",
		},
	}
	if err := workflow.applyGenerationDocumentContext(&payload); err != nil {
		t.Fatalf("applyGenerationDocumentContext() error = %v", err)
	}
	if len(payload.ReferenceAssetIDs) != 1 || payload.ReferenceAssetIDs[0] != "existing-image" {
		t.Fatalf("reference asset ids = %#v, want existing-image", payload.ReferenceAssetIDs)
	}
	if len(payload.ReferenceURLs) != 0 {
		t.Fatalf("reference urls = %#v, want none", payload.ReferenceURLs)
	}
}

func TestApplyGenerationDocumentContextFallsBackToCurrentSectionMainImage(t *testing.T) {
	db := filepath.Join(t.TempDir(), "settings.db")
	project := "project-a"
	seedGenerationTaskProject(t, db, project)
	seedGenerationTaskAsset(t, db, "main-image", "image", project)
	tasks := newTestGenerationTaskService(t, db, nil)
	if err := tasks.Upsert(GenerationTaskRecord{
		ID:           "main-task",
		ProjectID:    project,
		DocumentID:   "story-doc",
		SectionID:    "section_story",
		CapabilityID: "character",
		Kind:         "image",
		Status:       "completed",
		Assets: []GenerationAsset{{
			Kind:     "image",
			AssetID:  "main-image",
			URL:      "/api/v1/media-assets/main-image/content",
			Selected: true,
		}},
	}); err != nil {
		t.Fatal(err)
	}
	workflow := NewGenerationService(nil, tasks, nil)
	workflow.SetDocumentResolver(fakeGenerationDocumentResolver{
		documents: map[string]mediamcp.WorkspaceDocument{
			"story-doc": {
				ID:       "story-doc",
				Category: "character",
				Content:  "<!-- section-id: section_story -->\n## 陈远\n\n只有文字，没有正文图片。",
			},
		},
	})
	payload := generationMessageRequest{
		ProjectID: project,
		Kind:      "image",
		DocumentContext: &GenerationDocumentContext{
			DocumentID: "story-doc",
			SectionID:  "section_story",
		},
	}
	if err := workflow.applyGenerationDocumentContext(&payload); err != nil {
		t.Fatalf("applyGenerationDocumentContext() error = %v", err)
	}
	if len(payload.ReferenceAssetIDs) != 1 || payload.ReferenceAssetIDs[0] != "main-image" {
		t.Fatalf("reference asset ids = %#v, want main-image", payload.ReferenceAssetIDs)
	}
}

func TestApplyGenerationDocumentContextRejectsStaleDocumentVersion(t *testing.T) {
	workflow := NewGenerationService(nil, nil, nil)
	workflow.SetDocumentResolver(fakeGenerationDocumentResolver{
		documents: map[string]mediamcp.WorkspaceDocument{
			"story-doc": {ID: "story-doc", Version: 7, Content: "## 陈远\n\n描述"},
		},
	})
	stale := 6
	payload := generationMessageRequest{
		ProjectID: "project-a",
		DocumentContext: &GenerationDocumentContext{
			DocumentID:      "story-doc",
			SectionID:       "section_story",
			DocumentVersion: &stale,
		},
	}
	if err := workflow.applyGenerationDocumentContext(&payload); err == nil ||
		!strings.Contains(err.Error(), "文档版本已变化") {
		t.Fatalf("error = %v, want document version conflict", err)
	}
}

func TestGenerationReferencesFromMarkdownResolvesLegacyDocumentMentionToSingleSection(t *testing.T) {
	workflow := NewGenerationService(nil, nil, nil)
	workflow.SetDocumentResolver(fakeGenerationDocumentResolver{
		documents: map[string]mediamcp.WorkspaceDocument{
			"character-doc": {
				ID: "character-doc",
				Content: strings.Join([]string{
					"## 林书彤",
					"",
					"21 岁女大学生。",
					"",
					"![林书彤图](/api/v1/media-assets/lin-image/content)",
				}, "\n"),
			},
		},
	})

	assetIDs, referenceURLs := workflow.generationReferencesFromMarkdown(
		"project-a",
		"角色 @[林书彤](mention://character-doc)",
	)

	if len(assetIDs) != 1 || assetIDs[0] != "lin-image" {
		t.Fatalf("asset ids = %#v, want lin-image", assetIDs)
	}
	if len(referenceURLs) != 0 {
		t.Fatalf("reference urls = %#v, want none", referenceURLs)
	}
}

func TestGenerationReferencesFromMarkdownDoesNotResolveFirstLevelHeadingAsSingleSection(t *testing.T) {
	workflow := NewGenerationService(nil, nil, nil)
	workflow.SetDocumentResolver(fakeGenerationDocumentResolver{
		documents: map[string]mediamcp.WorkspaceDocument{
			"character-doc": {
				ID: "character-doc",
				Content: strings.Join([]string{
					"# 林书彤",
					"",
					"21 岁女大学生。",
					"",
					"![林书彤图](/api/v1/media-assets/lin-image/content)",
				}, "\n"),
			},
		},
	})

	assetIDs, referenceURLs := workflow.generationReferencesFromMarkdown(
		"project-a",
		"角色 @[林书彤](mention://character-doc)",
	)

	if len(assetIDs) != 1 || assetIDs[0] != "lin-image" {
		t.Fatalf("asset ids = %#v, want document-level image reference", assetIDs)
	}
	if len(referenceURLs) != 0 {
		t.Fatalf("reference urls = %#v, want none", referenceURLs)
	}
}

func TestGenerationReferencesFromMarkdownKeepsNoHeadingDocumentMention(t *testing.T) {
	workflow := NewGenerationService(nil, nil, nil)
	workflow.SetDocumentResolver(fakeGenerationDocumentResolver{
		documents: map[string]mediamcp.WorkspaceDocument{
			"reference-doc": {
				ID: "reference-doc",
				Content: strings.Join([]string{
					"没有标题的参考文档。",
					"",
					"![参考图](/api/v1/media-assets/ref-image/content)",
				}, "\n"),
			},
		},
	})

	assetIDs, referenceURLs := workflow.generationReferencesFromMarkdown(
		"project-a",
		"参考 @[设定](mention://reference-doc)",
	)

	if len(assetIDs) != 1 || assetIDs[0] != "ref-image" {
		t.Fatalf("asset ids = %#v, want ref-image", assetIDs)
	}
	if len(referenceURLs) != 0 {
		t.Fatalf("reference urls = %#v, want none", referenceURLs)
	}
}

func TestLibraryAssetIDFromGenerationAssetURLSupportsLegacyMediaAssetsPath(t *testing.T) {
	if got := libraryAssetIDFromGenerationAssetURL("/api/media/assets/ref-a/content"); got != "ref-a" {
		t.Fatalf("legacy media asset id = %q, want ref-a", got)
	}
	if got := libraryAssetIDFromGenerationAssetURL("/api/v1/media-assets/ref-b/content"); got != "ref-b" {
		t.Fatalf("media asset id = %q, want ref-b", got)
	}
	if got := libraryAssetIDFromGenerationAssetURL("/api/v1/projects/project-a/media-assets/ref-c/content"); got != "ref-c" {
		t.Fatalf("project media asset id = %q, want ref-c", got)
	}
	if got := libraryAssetIDFromGenerationAssetURL("http://localhost:5173/api/v1/projects/project-a/media-assets/ref-d/content"); got != "ref-d" {
		t.Fatalf("absolute project media asset id = %q, want ref-d", got)
	}
}

func TestCreateGenerationDocumentSectionBlockIDMatchesFrontendHash(t *testing.T) {
	tests := []struct {
		name              string
		documentID        string
		headingLevel      int
		headingOccurrence int
		headingText       string
		want              string
	}{
		{
			name:              "storyboard group",
			documentID:        "story-doc",
			headingLevel:      2,
			headingOccurrence: 1,
			headingText:       "第 01 组",
			want:              "section-fpqbti",
		},
		{
			name:              "chinese role title",
			documentID:        "角色册 第一章",
			headingLevel:      1,
			headingOccurrence: 2,
			headingText:       "林书彤",
			want:              "section-mutyck",
		},
		{
			name:              "normalized whitespace",
			documentID:        "doc-1",
			headingLevel:      3,
			headingOccurrence: 1,
			headingText:       "  视频   提示词  ",
			want:              "section-uwtz0i",
		},
		{
			name:              "latin prompt title",
			documentID:        "story-doc",
			headingLevel:      2,
			headingOccurrence: 3,
			headingText:       "Chen Yuan Prompt",
			want:              "section-s0hgoo",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := createGenerationDocumentSectionBlockID(
				tt.documentID,
				tt.headingLevel,
				tt.headingOccurrence,
				tt.headingText,
			); got != tt.want {
				t.Fatalf("section block id = %q, want %q", got, tt.want)
			}
		})
	}
}

type fakeGenerationDocumentResolver struct {
	documents map[string]mediamcp.WorkspaceDocument
}

func (resolver fakeGenerationDocumentResolver) RequireWorkspaceDocument(projectID string, documentID string) (mediamcp.WorkspaceDocument, error) {
	document, ok := resolver.documents[documentID]
	if !ok {
		return mediamcp.WorkspaceDocument{}, fmt.Errorf("document not found: %s", documentID)
	}
	return document, nil
}

func TestApplyGenerationDocumentContextInfersResourceTypeFromDocumentCategory(t *testing.T) {
	mediaAssets := newTestMediaAssets(t, t.TempDir()+"/settings.db", t.TempDir())
	workflow := NewGenerationService(nil, nil, mediaAssets)
	workflow.SetDocumentResolver(fakeGenerationDocumentResolver{
		documents: map[string]mediamcp.WorkspaceDocument{
			"character-doc": {
				ID:       "character-doc",
				Category: "character",
				Content: strings.Join([]string{
					"<!-- section-id: section_lin -->",
					"## 林书彤",
					"",
					"21 岁女大学生。",
				}, "\n"),
			},
			"reference-doc": {
				ID:       "reference-doc",
				Category: "reference",
				Content:  "# 原始资料",
			},
		},
	})

	tests := []struct {
		name         string
		documentID   string
		sectionID    string
		capabilityID string
		resourceType string
		want         string
	}{
		{
			name:       "infers from character document",
			documentID: "character-doc",
			sectionID:  "section_lin",
			want:       "character",
		},
		{
			name:         "explicit resourceType wins over category",
			documentID:   "reference-doc",
			resourceType: "prop",
			want:         "prop",
		},
		{
			name:         "legacy capabilityId naming a resource type is honored",
			documentID:   "reference-doc",
			capabilityID: "scene",
			want:         "scene",
		},
		{
			name:         "pure capability id falls back to category",
			documentID:   "character-doc",
			sectionID:    "section_lin",
			capabilityID: "image.generate",
			want:         "character",
		},
		{
			name:       "non-resource document stays empty",
			documentID: "reference-doc",
			want:       "",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			payload := generationMessageRequest{
				ProjectID:    "project-a",
				Prompt:       "提示词",
				CapabilityID: tt.capabilityID,
				ResourceType: tt.resourceType,
				DocumentContext: &GenerationDocumentContext{
					ProjectID:  "project-a",
					DocumentID: tt.documentID,
					SectionID:  tt.sectionID,
				},
			}
			if err := workflow.applyGenerationDocumentContext(&payload); err != nil {
				t.Fatalf("applyGenerationDocumentContext() error = %v", err)
			}
			if got := GenerationResourceTypeForRequest(payload); got != tt.want {
				t.Fatalf("resource type = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestApplyGenerationDocumentContextDerivesNotificationTarget(t *testing.T) {
	workflow := NewGenerationService(nil, nil, nil)
	workflow.SetDocumentResolver(fakeGenerationDocumentResolver{
		documents: map[string]mediamcp.WorkspaceDocument{
			"character-doc": {
				ID:       "character-doc",
				Title:    "角色册·杂役之首座",
				Category: "character",
				Content: strings.Join([]string{
					"<!-- section-id: section_shenyan -->",
					"## 沈砚（杂役期）",
					"",
					"杂役期外形锚点。",
				}, "\n"),
			},
		},
	})

	payload := generationMessageRequest{
		ProjectID: "project-a",
		Prompt:    "角色合成板",
		DocumentContext: &GenerationDocumentContext{
			ProjectID:  "project-a",
			DocumentID: "character-doc",
			SectionID:  "section_shenyan",
		},
	}
	if err := workflow.applyGenerationDocumentContext(&payload); err != nil {
		t.Fatalf("applyGenerationDocumentContext() error = %v", err)
	}
	target := payload.NotificationTarget
	if target == nil {
		t.Fatal("notification target was not derived")
	}
	if target.Kind != "document-section" || target.DocumentID != "character-doc" ||
		target.DocumentTitle != "角色册·杂役之首座" {
		t.Fatalf("notification target = %#v", target)
	}
	if target.Section.BlockID != "section_shenyan" || target.Section.HeadingText != "沈砚（杂役期）" {
		t.Fatalf("notification section = %#v", target.Section)
	}
	if target.Section.HeadingOccurrence != 1 {
		t.Fatalf("heading occurrence = %d, want 1", target.Section.HeadingOccurrence)
	}
	if !strings.Contains(target.Section.Markdown, "杂役期外形锚点") {
		t.Fatalf("notification markdown = %q", target.Section.Markdown)
	}
}

func TestApplyGenerationDocumentContextKeepsExplicitNotificationTarget(t *testing.T) {
	workflow := NewGenerationService(nil, nil, nil)
	workflow.SetDocumentResolver(fakeGenerationDocumentResolver{
		documents: map[string]mediamcp.WorkspaceDocument{
			"character-doc": {
				ID:      "character-doc",
				Title:   "角色册",
				Content: "<!-- section-id: section_shenyan -->\n## 沈砚（杂役期）\n\n杂役。",
			},
		},
	})
	explicit := &GenerationNotificationTarget{Kind: "custom", DocumentTitle: "调用方指定"}
	payload := generationMessageRequest{
		ProjectID:          "project-a",
		Prompt:             "角色合成板",
		NotificationTarget: explicit,
		DocumentContext: &GenerationDocumentContext{
			ProjectID:  "project-a",
			DocumentID: "character-doc",
			SectionID:  "section_shenyan",
		},
	}
	if err := workflow.applyGenerationDocumentContext(&payload); err != nil {
		t.Fatalf("applyGenerationDocumentContext() error = %v", err)
	}
	if payload.NotificationTarget != explicit {
		t.Fatalf("explicit notification target was replaced: %#v", payload.NotificationTarget)
	}
}
