package generation

import (
	"regexp"
	"strings"

	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/text"
)

var (
	generationMarkdownInlineImagePattern    = regexp.MustCompile(`!\[[^\]]*\]\((?:<[^>]*>|[^)]*)\)`)
	generationMarkdownReferenceImagePattern = regexp.MustCompile(`!\[[^\]]*\]\[[^\]]*\]`)
)

// generationImageReferencesFromMarkdown extracts image references from a
// Markdown fragment using Goldmark's block/inline tree. Images inside
// blockquotes and code blocks are intentionally excluded: a quote is not an
// implicit reference binding. List, table and reference-style images are
// handled by the same AST path as ordinary paragraph images.
func generationImageReferencesFromMarkdown(markdown string) ([]string, []string) {
	source := []byte(markdown)
	root := goldmark.DefaultParser().Parse(text.NewReader(source))
	assetIDs := []string{}
	referenceURLs := []string{}
	seen := map[string]bool{}

	_ = ast.Walk(root, func(node ast.Node, entering bool) (ast.WalkStatus, error) {
		if !entering || node.Kind() != ast.KindImage {
			return ast.WalkContinue, nil
		}
		if generationImageHasExcludedAncestor(node) {
			return ast.WalkContinue, nil
		}
		image, ok := node.(*ast.Image)
		if !ok {
			return ast.WalkContinue, nil
		}
		alt := generationImageAltText(image, source)
		destination := strings.TrimSpace(string(image.Destination))
		if destination == "" || isGenerationPlaceholderImage(alt, destination) {
			return ast.WalkContinue, nil
		}
		if assetID := libraryAssetIDFromGenerationAssetURL(destination); assetID != "" {
			key := "asset:" + assetID
			if !seen[key] {
				seen[key] = true
				assetIDs = append(assetIDs, assetID)
			}
			return ast.WalkContinue, nil
		}
		key := "url:" + destination
		if !seen[key] {
			seen[key] = true
			referenceURLs = append(referenceURLs, destination)
		}
		return ast.WalkContinue, nil
	})

	return uniqueCompactStrings(assetIDs), uniqueCompactStrings(referenceURLs)
}

func generationImageHasExcludedAncestor(node ast.Node) bool {
	for parent := node.Parent(); parent != nil; parent = parent.Parent() {
		switch parent.(type) {
		case *ast.Blockquote, *ast.CodeBlock, *ast.FencedCodeBlock:
			return true
		}
	}
	return false
}

func generationImageAltText(image *ast.Image, source []byte) string {
	var alt strings.Builder
	for child := image.FirstChild(); child != nil; child = child.NextSibling() {
		switch value := child.(type) {
		case *ast.Text:
			alt.Write(value.Value(source))
		case *ast.String:
			alt.Write(value.Value)
		}
	}
	return alt.String()
}

// stripGenerationDocumentImageLines removes image syntax from prompt text while
// leaving surrounding prose and blockquote text intact. It is deliberately
// separate from reference extraction: prompt cleanup is textual, whereas
// reference extraction needs the Markdown structure.
func stripGenerationDocumentImageLines(markdown string) string {
	lines := strings.Split(markdown, "\n")
	result := make([]string, 0, len(lines))
	for _, line := range lines {
		cleaned := generationMarkdownInlineImagePattern.ReplaceAllString(line, "")
		cleaned = generationMarkdownReferenceImagePattern.ReplaceAllString(cleaned, "")
		// 只在图片语法被剥掉后丢弃残行，避免改动用户原本的空白排版；
		// 剥完只剩引用标记（"> "）的行同样丢弃，否则模型会看到孤立引号。
		if strings.TrimSpace(cleaned) == "" && strings.TrimSpace(line) != "" {
			continue
		}
		if cleaned != line && strings.Trim(strings.TrimSpace(cleaned), ">") == "" {
			continue
		}
		result = append(result, cleaned)
	}
	return strings.Join(result, "\n")
}

func isGenerationPlaceholderImage(alt string, source string) bool {
	return strings.HasPrefix(alt, "mediago-drama-section-image-pending:") ||
		strings.HasPrefix(alt, "media-cli-section-image-pending:") ||
		strings.HasPrefix(source, "data:image/svg+xml")
}
