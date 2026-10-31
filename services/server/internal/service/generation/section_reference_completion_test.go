package generation

import (
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	core "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
)

func TestDocumentContextBindsEveryCharacterImageWithoutClientMetadata(t *testing.T) {
	w := NewGenerationService(nil, nil, nil)
	w.SetDocumentResolver(fakeGenerationDocumentResolver{documents: map[string]mediamcp.WorkspaceDocument{
		"story": {ID: "story", Category: "storyboard", Content: "<!-- section-id: shot -->\n## 镜头\n@[小林](mention://roles/lin)"},
		"roles": {ID: "roles", Category: "character", Content: "<!-- section-id: lin -->\n## 小林\n![正面](https://example.test/front.png)\n\n![全身](https://example.test/body.png)"},
	}})
	payload := GenerationMessageRequest{ProjectID: "p", Kind: "video", DocumentContext: &GenerationDocumentContext{DocumentID: "story", SectionID: "shot"}, Params: map[string]any{"videoMode": "startEndRequired"}}
	if err := w.applyGenerationDocumentContext(&payload); err != nil {
		t.Fatal(err)
	}
	if len(payload.ReferenceBindings) != 2 {
		t.Fatalf("bindings = %#v, want both role images bound", payload.ReferenceBindings)
	}
	route := core.ModelRoute{ID: "custom-role-video", Kind: core.KindVideo, SupportsReferenceURLs: true}
	urls, err := w.resolveGenerationReferences(route, payload)
	if err != nil {
		t.Fatal(err)
	}
	request, err := w.generationRequestFromMessage(payload, route, urls)
	if err != nil {
		t.Fatal(err)
	}
	if len(request.ReferenceMedia) != 2 {
		t.Fatalf("typed refs = %#v", request.ReferenceMedia)
	}
	for _, ref := range request.ReferenceMedia {
		if ref.Role != core.ReferenceRoleReference || ref.ReferenceName != "小林" {
			t.Fatalf("ref = %#v", ref)
		}
	}
	prompt := w.providerPromptForGeneration(route, payload)
	if strings.Contains(prompt, "mention://") || !strings.Contains(prompt, "@图片1") || !strings.Contains(prompt, "@图片2") {
		t.Fatalf("prompt = %q", prompt)
	}
}

func TestDocumentMentionUsesSingleSectionAdditionalImages(t *testing.T) {
	db := filepath.Join(t.TempDir(), "db.sqlite")
	seedGenerationTaskProject(t, db, "p")
	seedGenerationTaskAsset(t, db, "extra", "image", "p")
	tasks := newTestGenerationTaskService(t, db, nil)
	if err := tasks.repo.ReplaceProjectSectionReferenceImages("p", "roles", "lin", []domain.ProjectSectionReferenceImageModel{{ID: "extra-row", ProjectID: "p", DocumentID: "roles", SectionID: "lin", AssetID: "extra"}}); err != nil {
		t.Fatal(err)
	}
	w := &GenerationService{generationTasks: tasks}
	w.SetDocumentResolver(fakeGenerationDocumentResolver{documents: map[string]mediamcp.WorkspaceDocument{
		"roles": {ID: "roles", Category: "character", Content: "<!-- section-id: lin -->\n## 小林\n![源图](https://example.test/source.png)"},
	}})
	ids, urls, err := w.resolveDocumentMentionImages("p", "@[小林](mention://roles?kind=document)", true)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(ids, []string{"extra"}) || len(urls) != 0 {
		t.Fatalf("ids=%v urls=%v", ids, urls)
	}
}

func TestSectionBoundariesIgnoreHeadingsInCodeExamples(t *testing.T) {
	doc := mediamcp.WorkspaceDocument{ID: "roles", Content: "<!-- section-id: lin -->\n## 小林\n描述\n\n```md\n## 示例标题\n![示例](https://example.test/code.png)\n```\n\n![真人](https://example.test/real.png)"}
	section, ok := generationSingleDocumentSection(doc)
	if !ok {
		t.Fatal("code example heading was treated as a second section")
	}
	_, urls := generationImageReferencesFromMarkdown(section.Markdown)
	if !reflect.DeepEqual(urls, []string{"https://example.test/real.png"}) {
		t.Fatalf("urls=%v", urls)
	}
}

func TestExplicitSectionPromptDoesNotLeakImageLinks(t *testing.T) {
	w := NewGenerationService(nil, nil, nil)
	w.SetDocumentResolver(fakeGenerationDocumentResolver{documents: map[string]mediamcp.WorkspaceDocument{"roles": {ID: "roles", Category: "character", Content: "<!-- section-id: lin -->\n## 小林\n文字"}}})
	payload := GenerationMessageRequest{ProjectID: "p", Kind: "image", Prompt: "保留描述\n> ![例子](https://example.test/excluded.png)", DocumentContext: &GenerationDocumentContext{DocumentID: "roles", SectionID: "lin"}}
	if err := w.applyGenerationDocumentContext(&payload); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(payload.Prompt, "excluded.png") || !strings.Contains(payload.Prompt, "保留描述") {
		t.Fatalf("prompt=%q", payload.Prompt)
	}
}
