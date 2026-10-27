package generation

import (
	"reflect"
	"strings"
	"testing"
)

func TestGenerationImageReferencesFromMarkdownUsesGoldmarkNodes(t *testing.T) {
	markdown := strings.Join([]string{
		"普通图：",
		"",
		"![正面](/api/v1/media-assets/front/content)",
		"",
		"> ![引用图](/api/v1/media-assets/quoted/content)",
		"",
		"- ![侧面](/api/v1/media-assets/side/content)",
		"",
		"| 视图 | 图片 |",
		"| --- | --- |",
		"| 背面 | ![背面](/api/v1/media-assets/back/content) |",
		"",
		"引用式：![参考][ref]",
		"",
		"[ref]: /api/v1/media-assets/reference-style/content",
	}, "\n")

	assetIDs, referenceURLs := generationImageReferencesFromMarkdown(markdown)
	want := []string{"front", "side", "back", "reference-style"}
	if !reflect.DeepEqual(assetIDs, want) {
		t.Fatalf("asset ids = %#v, want %#v", assetIDs, want)
	}
	if len(referenceURLs) != 0 {
		t.Fatalf("reference urls = %#v, want none", referenceURLs)
	}
}

func TestStripGenerationDocumentImageLinesRemovesQuotedImageButKeepsText(t *testing.T) {
	prompt := strings.Join([]string{
		"## 角色",
		"",
		"![正文图](/api/v1/media-assets/body/content)",
		"",
		"> 引用说明",
		"> ![引用图](/api/v1/media-assets/quoted/content)",
		"",
		"保留文字。",
	}, "\n")

	got := stripGenerationDocumentImageLines(prompt)
	if strings.Contains(got, "media-assets") || strings.Contains(got, "![") {
		t.Fatalf("prompt = %q, want image syntax removed", got)
	}
	if !strings.Contains(got, "引用说明") || !strings.Contains(got, "保留文字。") {
		t.Fatalf("prompt = %q, want prose retained", got)
	}
}
