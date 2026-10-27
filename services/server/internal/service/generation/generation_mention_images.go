package generation

import (
	"fmt"
	"strings"
)

// resolveDocumentMentionImages resolves direct mentions at submission time. It does not recurse into older variants.
func (workflow *GenerationService) resolveDocumentMentionImages(projectID, markdown string, required bool) ([]string, []string, error) {
	refs := generationMentionsFromMarkdown(markdown)
	if len(refs) == 0 {
		return nil, nil, nil
	}
	var selected []SelectedGenerationAssetRecord
	if workflow.generationTasks != nil {
		response, err := workflow.ListSelectedGenerationAssets(projectID, SelectedGenerationAssetQuery{})
		if err != nil {
			return nil, nil, fmt.Errorf("loading selected reference images: %w", err)
		}
		selected = response.Assets
	}
	var ids, urls []string
	for _, ref := range refs {
		if ref.Kind == "asset" {
			ids = append(ids, ref.AssetID)
			continue
		}
		if workflow.documents == nil {
			return nil, nil, fmt.Errorf("workspace document resolver is not configured")
		}
		doc, err := workflow.documents.RequireWorkspaceDocument(projectID, ref.DocumentID)
		if err != nil {
			return nil, nil, fmt.Errorf("reading @ document %s: %w", ref.DocumentID, err)
		}
		text := doc.Content
		resolvedBlockID := ref.BlockID
		if ref.Kind == "section" {
			section, blockID, ok := generationDocumentSectionReference(doc, ref.BlockID, ref.Title)
			if !ok {
				return nil, nil, fmt.Errorf("@ section missing: %s/%s", ref.DocumentID, ref.BlockID)
			}
			resolvedBlockID = blockID
			text = section.Markdown
		} else if section, ok := generationSingleDocumentSection(doc); ok {
			text = section.Markdown
		} else if required && (doc.Category == "character" || doc.Category == "scene" || doc.Category == "prop") {
			return nil, nil, fmt.Errorf("@ %s must select a specific state section before media generation", ref.DocumentID)
		}
		nextIDs, nextURLs := selectedImagesForMention(selected, ref, resolvedBlockID)
		if ref.Kind == "section" {
			extraIDs, extraURLs, err := workflow.sectionReferenceImagesForMention(
				projectID,
				ref.DocumentID,
				resolvedBlockID,
			)
			if err != nil {
				return nil, nil, err
			}
			nextIDs = append(nextIDs, extraIDs...)
			nextURLs = append(nextURLs, extraURLs...)
		}
		if len(nextIDs)+len(nextURLs) == 0 {
			nextIDs, nextURLs = generationImageReferencesFromMarkdown(text)
		}
		category := strings.ToLower(strings.TrimSpace(doc.Category))
		visual := category == "character" || category == "scene" || category == "prop"
		if required && visual && len(nextIDs)+len(nextURLs) == 0 {
			return nil, nil, fmt.Errorf("@ %s/%s has text but no selected reference image; generate/select its image before submitting media", ref.DocumentID, ref.BlockID)
		}
		ids = append(ids, nextIDs...)
		urls = append(urls, nextURLs...)
	}
	return uniqueCompactStrings(ids), uniqueCompactStrings(urls), nil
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
