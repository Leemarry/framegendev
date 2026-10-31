package generation

import (
	"fmt"
	"strings"

	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

// generationMentionImageRef is one concrete image a mention resolves to.
type generationMentionImageRef struct {
	AssetID string
	URL     string
}

// resolveDocumentMentionImages resolves direct mentions at submission time. It does not recurse into older variants.
func (workflow *GenerationService) resolveDocumentMentionImages(projectID, markdown string, required bool) ([]string, []string, error) {
	bindings, err := workflow.resolveDocumentMentionBindings(projectID, markdown, required)
	if err != nil {
		return nil, nil, err
	}
	if len(bindings) == 0 {
		return nil, nil, nil
	}
	ids := make([]string, 0, len(bindings))
	urls := make([]string, 0, len(bindings))
	for _, binding := range bindings {
		if binding.AssetID != "" {
			ids = append(ids, binding.AssetID)
			continue
		}
		urls = append(urls, binding.URL)
	}
	return uniqueCompactStrings(ids), uniqueCompactStrings(urls), nil
}

// resolveDocumentMentionBindings resolves every image reachable from a direct
// @ mention while keeping the mention it came from. Bindings are the single
// source of truth for the follow-up steps: reference asset ids, reference URLs,
// typed reference media and prompt tokens are all derived from this result, so a
// mention of one section holding two images stays one labelled mention with two
// images instead of collapsing into anonymous URLs.
func (workflow *GenerationService) resolveDocumentMentionBindings(projectID, markdown string, required bool) ([]GenerationReferenceBinding, error) {
	refs := generationMentionsFromMarkdown(markdown)
	if len(refs) == 0 {
		return nil, nil
	}
	var selected []SelectedGenerationAssetRecord
	if workflow.generationTasks != nil {
		response, err := workflow.ListSelectedGenerationAssets(projectID, SelectedGenerationAssetQuery{})
		if err != nil {
			return nil, fmt.Errorf("loading selected reference images: %w", err)
		}
		selected = response.Assets
	}

	bindings := make([]GenerationReferenceBinding, 0, len(refs))
	for _, ref := range refs {
		resolvedBlockID, images, err := workflow.documentMentionImages(projectID, ref, selected, required)
		if err != nil {
			return nil, err
		}
		// 提示词里的 mention 用的是文档里写下的 block id，绑定沿用同一个值
		// 才能和 mention key 对上；只有标题回退命中时才用它解析出的 id。
		blockID := strings.TrimSpace(ref.BlockID)
		if blockID == "" {
			blockID = resolvedBlockID
		}
		for _, image := range images {
			bindings = append(bindings, GenerationReferenceBinding{
				Kind:          ref.Kind,
				DocumentID:    ref.DocumentID,
				BlockID:       blockID,
				AssetID:       image.AssetID,
				URL:           image.URL,
				ReferenceName: ref.Title,
			})
		}
	}
	return normalizeGenerationReferenceBindings(bindings), nil
}

// documentMentionImages resolves the images one mention stands for: assets the
// user already selected for that section first, then the section's additional
// reference images, then images written inline in the document body.
func (workflow *GenerationService) documentMentionImages(
	projectID string,
	ref generationMentionReference,
	selected []SelectedGenerationAssetRecord,
	required bool,
) (string, []generationMentionImageRef, error) {
	if ref.Kind == "asset" {
		if ref.AssetID == "" {
			return "", nil, nil
		}
		return "", []generationMentionImageRef{{AssetID: ref.AssetID}}, nil
	}
	if workflow.documents == nil {
		return "", nil, fmt.Errorf("workspace document resolver is not configured")
	}
	doc, err := workflow.documents.RequireWorkspaceDocument(projectID, ref.DocumentID)
	if err != nil {
		return "", nil, fmt.Errorf("reading @ document %s: %w", ref.DocumentID, err)
	}

	text := doc.Content
	resolvedBlockID := ref.BlockID
	if ref.Kind == "section" {
		section, blockID, ok := generationDocumentSectionReference(doc, ref.BlockID, ref.Title)
		if !ok {
			return "", nil, fmt.Errorf("@ section missing: %s/%s", ref.DocumentID, ref.BlockID)
		}
		resolvedBlockID = blockID
		text = section.Markdown
	} else if section, ok := generationSingleDocumentSection(doc); ok {
		text = section.Markdown
		// 整篇文档只有一个 section 时，@文档 等价于 @该 section，
		// 附加参考图也要按这个 section 取，否则用户挑的图会被漏掉。
		if resolvedBlockID == "" {
			resolvedBlockID = section.BlockID
		}
	} else if required && isVisualGenerationDocumentCategory(doc.Category) {
		return "", nil, fmt.Errorf("@ %s must select a specific state section before media generation", ref.DocumentID)
	}

	images := generationMentionImageRefs(selectedImagesForMention(selected, ref, resolvedBlockID))
	if resolvedBlockID != "" {
		extraIDs, extraURLs, err := workflow.sectionReferenceImagesForMention(
			projectID,
			ref.DocumentID,
			resolvedBlockID,
		)
		if err != nil {
			return "", nil, err
		}
		images = append(images, generationMentionImageRefs(extraIDs, extraURLs)...)
	}
	if len(images) == 0 {
		assetIDs, referenceURLs := generationImageReferencesFromMarkdown(text)
		images = append(images, generationMentionImageRefs(assetIDs, referenceURLs)...)
	}
	if required && isVisualGenerationDocumentCategory(doc.Category) && len(images) == 0 {
		return "", nil, fmt.Errorf("@ %s/%s has text but no selected reference image; generate/select its image before submitting media", ref.DocumentID, resolvedBlockID)
	}
	return resolvedBlockID, images, nil
}

// generationMentionReferencesFromBindings derives the request-level reference
// fields from mention bindings: library asset ids, direct URLs, and the typed
// reference media that carries the mention label. Media is only produced for
// URL-backed bindings; asset-backed ones already travel as reference asset ids.
func generationMentionReferencesFromBindings(bindings []GenerationReferenceBinding) ([]string, []string, []coregeneration.ReferenceMedia) {
	assetIDs := []string{}
	urls := []string{}
	media := []coregeneration.ReferenceMedia{}
	seenAssetIDs := map[string]bool{}
	seenURLs := map[string]bool{}
	for _, binding := range bindings {
		if assetID := strings.TrimSpace(binding.AssetID); assetID != "" {
			if !seenAssetIDs[assetID] {
				seenAssetIDs[assetID] = true
				assetIDs = append(assetIDs, assetID)
			}
			continue
		}
		referenceURL := strings.TrimSpace(binding.URL)
		if referenceURL == "" || seenURLs[referenceURL] {
			continue
		}
		seenURLs[referenceURL] = true
		urls = append(urls, referenceURL)
		// 文档里的图片语法一定是图片，占位/排除规则已在抽取阶段处理过。
		media = append(media, coregeneration.ReferenceMedia{
			Kind:          coregeneration.KindImage,
			Role:          coregeneration.ReferenceRoleReference,
			ReferenceName: strings.TrimSpace(binding.ReferenceName),
			URL:           referenceURL,
		})
	}
	return uniqueCompactStrings(assetIDs), uniqueCompactStrings(urls), media
}

func (workflow *GenerationService) sectionReferenceImagesForMention(
	projectID string,
	documentID string,
	sectionID string,
) ([]string, []string, error) {
	if workflow == nil || workflow.generationTasks == nil {
		return nil, nil, nil
	}
	response, err := workflow.ListSectionReferenceImages(projectID, documentID)
	if err != nil {
		return nil, nil, fmt.Errorf("loading section reference images: %w", err)
	}
	var ids, urls []string
	for _, asset := range response.Assets {
		if asset.SectionID != sectionID || !strings.EqualFold(strings.TrimSpace(asset.Kind), "image") {
			continue
		}
		if asset.AssetID != "" {
			ids = append(ids, asset.AssetID)
		} else if strings.TrimSpace(asset.URL) != "" {
			urls = append(urls, asset.URL)
		}
	}
	return uniqueCompactStrings(ids), uniqueCompactStrings(urls), nil
}

func selectedImagesForMention(selected []SelectedGenerationAssetRecord, ref generationMentionReference, resolvedBlockID string) ([]string, []string) {
	var ids, urls []string
	for _, asset := range selected {
		if asset.Kind != "image" || asset.SourceDocumentID != ref.DocumentID {
			continue
		}
		if ref.Kind == "section" && resolvedBlockID != "" && asset.ResourceID != resolvedBlockID {
			continue
		}
		if asset.MediaAssetID != "" {
			ids = append(ids, asset.MediaAssetID)
		} else if asset.URL != "" {
			urls = append(urls, asset.URL)
		}
	}
	return uniqueCompactStrings(ids), uniqueCompactStrings(urls)
}

func generationMentionImageRefs(assetIDs []string, referenceURLs []string) []generationMentionImageRef {
	images := make([]generationMentionImageRef, 0, len(assetIDs)+len(referenceURLs))
	for _, assetID := range uniqueCompactStrings(assetIDs) {
		images = append(images, generationMentionImageRef{AssetID: assetID})
	}
	for _, referenceURL := range uniqueCompactStrings(referenceURLs) {
		images = append(images, generationMentionImageRef{URL: referenceURL})
	}
	return images
}

// isVisualGenerationDocumentCategory reports whether a document category owns
// reference images that a media generation must be able to bind.
func isVisualGenerationDocumentCategory(category string) bool {
	switch strings.ToLower(strings.TrimSpace(category)) {
	case "character", "scene", "prop":
		return true
	default:
		return false
	}
}
