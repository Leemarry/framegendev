package generation

import (
	"fmt"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf16"

	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
)

var (
	generationDocumentHeadingPattern          = regexp.MustCompile(`^(#{1,6})\s+(.+?)\s*$`)
	generationDocumentSectionHeadingPattern   = regexp.MustCompile(`^##\s+(.+?)\s*$`)
	generationDocumentMentionPattern          = regexp.MustCompile(`@\[((?:\\.|[^\]\\])*)\]\((?:<([^>]+)>|([^\s)]+))\)`)
	generationDocumentSectionIDCommentPattern = regexp.MustCompile(`^\s*<!--\s*section-id:\s*([A-Za-z0-9_-]+)\s*-->\s*$`)
)

const generationDocumentSectionHeadingLevel = 2

// GenerationDocumentResolver reads workspace documents for generation context.
type GenerationDocumentResolver interface {
	RequireWorkspaceDocument(projectID string, documentID string) (mediamcp.WorkspaceDocument, error)
}

// GenerationProjectConfigResolver reads workspace project config when available.
type GenerationProjectConfigResolver interface {
	LoadProjectConfig(projectID string) (mediamcp.ProjectConfig, error)
}

type generationDocumentSection struct {
	BlockID  string
	Markdown string
	Title    string
}

type generationMentionReference struct {
	AssetID    string
	BlockID    string
	DocumentID string
	Kind       string
	Title      string
}

func (workflow *GenerationService) generationProjectName(projectID string) string {
	projectID = GenerationProjectIDForRequest(projectID, "")
	if projectID == "" || workflow == nil || workflow.documents == nil {
		return ""
	}
	resolver, ok := workflow.documents.(GenerationProjectConfigResolver)
	if !ok {
		return ""
	}
	config, err := resolver.LoadProjectConfig(projectID)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(config.Name)
}

func (workflow *GenerationService) applyGenerationDocumentContext(payload *generationMessageRequest) error {
	if payload == nil || payload.DocumentContext == nil {
		return nil
	}
	context := payload.DocumentContext
	documentID := strings.TrimSpace(context.DocumentID)
	if documentID == "" {
		return fmt.Errorf("documentContext.documentId is required")
	}
	if strings.TrimSpace(payload.DocumentID) != "" && strings.TrimSpace(payload.DocumentID) != documentID {
		return fmt.Errorf("documentContext.documentId does not match documentId")
	}
	payload.DocumentID = documentID
	if workflow.documents == nil {
		return fmt.Errorf("workspace document resolver is not configured")
	}

	contextProjectID := GenerationProjectIDForRequest(context.ProjectID, "")
	if payload.ProjectID != "" && contextProjectID != "" && payload.ProjectID != contextProjectID {
		return fmt.Errorf("documentContext.projectId does not match projectId")
	}
	if payload.ProjectID == "" {
		payload.ProjectID = contextProjectID
	}

	sectionID := strings.TrimSpace(context.SectionID)
	if payload.SectionID == "" {
		payload.SectionID = sectionID
	}

	document, err := workflow.documents.RequireWorkspaceDocument(payload.ProjectID, documentID)
	if err != nil {
		return err
	}
	if context.DocumentVersion != nil && document.Version != *context.DocumentVersion {
		return fmt.Errorf(
			"文档版本已变化：期望 v%d，当前 v%d，请保存并刷新后重试",
			*context.DocumentVersion,
			document.Version,
		)
	}

	// 资源归属由服务端推断，不依赖调用方自报：显式 resourceType（或旧式
	// capabilityId=资源类型）优先，否则取目标文档的 category。
	if GenerationResourceTypeForRequest(*payload) == "" {
		payload.ResourceType = selectedGenerationResourceType(document.Category)
	}

	markdown := document.Content
	var section generationDocumentSection
	if sectionID != "" {
		var ok bool
		section, ok = generationDocumentSectionByBlockID(document, sectionID)
		if !ok {
			return fmt.Errorf("文档 section 不存在：%s", sectionID)
		}
		markdown = section.Markdown
		payload.DocumentSectionHeading = generationDocumentSectionHeadingLineText(section.Markdown)
	}
	// Agent 批次只带 documentId/sectionId，不会自己填 notificationTarget；
	// 这里按文档上下文补一个，让批量里的每一张都走既有的单张完成通知。
	if sectionID != "" && (payload.NotificationTarget == nil || strings.TrimSpace(payload.NotificationTarget.Kind) == "") {
		payload.NotificationTarget = generationNotificationTargetForDocumentSection(payload.ProjectID, document, section)
	}

	if payload.Prompt == "" {
		payload.Prompt = strings.TrimSpace(stripGenerationDocumentImageLines(stripGenerationSectionIDCommentLines(markdown)))
	} else {
		// 显式提示词里夹带的图片语法既不是参考声明，也不该出现在给模型的
		// 提示词里：文档上下文下统一剥掉，参考图由下面的 mention/section 解析决定。
		payload.Prompt = strings.TrimSpace(stripGenerationDocumentImageLines(payload.Prompt))
	}

	if generationUsesCurrentSectionImageReferences(payload, sectionID) {
		assetIDs, referenceURLs := generationImageReferencesFromMarkdown(markdown)
		if len(assetIDs) == 0 && len(referenceURLs) == 0 {
			assetIDs, referenceURLs, err = workflow.currentSectionSelectedImageReferences(
				payload.ProjectID,
				documentID,
				sectionID,
			)
			if err != nil {
				return err
			}
		}
		payload.ReferenceAssetIDs = uniqueCompactStrings(append(payload.ReferenceAssetIDs, assetIDs...))
		payload.ReferenceURLs = uniqueCompactStrings(append(payload.ReferenceURLs, referenceURLs...))
	}

	sourceMarkdown := markdown
	if payload.Prompt != "" {
		sourceMarkdown += "\n\n" + payload.Prompt
	}
	mentionBindings, resolveErr := workflow.resolveDocumentMentionBindings(
		payload.ProjectID,
		sourceMarkdown,
		payload.Kind == "image" || payload.Kind == "video",
	)
	if resolveErr != nil {
		return resolveErr
	}
	// mention 解析结果只产出一份绑定，资产 id、直链和带标签的参考素材
	// 都由这份绑定派生，避免三个字段各自算一遍又互相不一致。
	payload.ReferenceBindings = normalizeGenerationReferenceBindings(append(
		payload.ReferenceBindings,
		mentionBindings...,
	))
	mentionAssetIDs, mentionURLs, mentionMedia := generationMentionReferencesFromBindings(mentionBindings)
	payload.ReferenceAssetIDs = uniqueCompactStrings(append(payload.ReferenceAssetIDs, mentionAssetIDs...))
	payload.ReferenceURLs = uniqueCompactStrings(append(payload.ReferenceURLs, mentionURLs...))
	payload.ReferenceMedia = append(payload.ReferenceMedia, mentionMedia...)
	return nil
}

func generationUsesCurrentSectionImageReferences(payload *generationMessageRequest, sectionID string) bool {
	if payload == nil || sectionID == "" {
		return false
	}
	kind := strings.ToLower(strings.TrimSpace(payload.Kind))
	if kind != "" && kind != "image" {
		return false
	}
	switch strings.ToLower(strings.TrimSpace(GenerationResourceTypeForRequest(*payload))) {
	case "character", "scene", "prop":
		return true
	default:
		return false
	}
}

func (workflow *GenerationService) currentSectionSelectedImageReferences(
	projectID string,
	documentID string,
	sectionID string,
) ([]string, []string, error) {
	if workflow == nil || workflow.generationTasks == nil {
		return nil, nil, nil
	}
	response, err := workflow.ListSelectedGenerationAssets(projectID, SelectedGenerationAssetQuery{
		SourceDocumentID: documentID,
		ResourceID:       sectionID,
	})
	if err != nil {
		return nil, nil, fmt.Errorf("loading current section reference image: %w", err)
	}
	assetIDs := []string{}
	referenceURLs := []string{}
	for _, asset := range response.Assets {
		if !strings.EqualFold(strings.TrimSpace(asset.Kind), "image") {
			continue
		}
		if asset.MediaAssetID != "" {
			assetIDs = append(assetIDs, asset.MediaAssetID)
		} else if strings.TrimSpace(asset.URL) != "" {
			referenceURLs = append(referenceURLs, asset.URL)
		}
	}
	extras, err := workflow.ListSectionReferenceImages(projectID, documentID)
	if err != nil {
		return nil, nil, fmt.Errorf("loading current section additional reference images: %w", err)
	}
	for _, asset := range extras.Assets {
		if asset.SectionID != sectionID || !strings.EqualFold(strings.TrimSpace(asset.Kind), "image") {
			continue
		}
		if asset.AssetID != "" {
			assetIDs = append(assetIDs, asset.AssetID)
		} else if strings.TrimSpace(asset.URL) != "" {
			referenceURLs = append(referenceURLs, asset.URL)
		}
	}
	return uniqueCompactStrings(assetIDs), uniqueCompactStrings(referenceURLs), nil
}

func (workflow *GenerationService) generationReferencesFromMarkdown(projectID string, markdown string) ([]string, []string) {
	assetIDs, referenceURLs := generationImageReferencesFromMarkdown(markdown)
	mentionAssetIDs, mentionReferenceURLs := workflow.generationMentionReferencesFromMarkdown(projectID, markdown)
	assetIDs = append(assetIDs, mentionAssetIDs...)
	referenceURLs = append(referenceURLs, mentionReferenceURLs...)
	return uniqueCompactStrings(assetIDs), uniqueCompactStrings(referenceURLs)
}

func (workflow *GenerationService) generationMentionReferencesFromMarkdown(projectID string, markdown string) ([]string, []string) {
	assetIDs := []string{}
	referenceURLs := []string{}
	for _, reference := range generationMentionsFromMarkdown(markdown) {
		switch reference.Kind {
		case "asset":
			if reference.AssetID != "" {
				assetIDs = append(assetIDs, reference.AssetID)
			}
		case "document", "section":
			if workflow.documents == nil || reference.DocumentID == "" {
				continue
			}
			document, err := workflow.documents.RequireWorkspaceDocument(projectID, reference.DocumentID)
			if err != nil {
				continue
			}
			referencedMarkdown := document.Content
			if reference.Kind == "section" && reference.BlockID != "" {
				section, _, ok := generationDocumentSectionReference(document, reference.BlockID, reference.Title)
				if !ok {
					continue
				}
				referencedMarkdown = section.Markdown
			} else if reference.Kind == "document" {
				if section, ok := generationSingleDocumentSection(document); ok {
					referencedMarkdown = section.Markdown
				}
			}
			nextAssetIDs, nextReferenceURLs := generationImageReferencesFromMarkdown(referencedMarkdown)
			assetIDs = append(assetIDs, nextAssetIDs...)
			referenceURLs = append(referenceURLs, nextReferenceURLs...)
		}
	}

	return uniqueCompactStrings(assetIDs), uniqueCompactStrings(referenceURLs)
}

func generationMentionsFromMarkdown(markdown string) []generationMentionReference {
	references := []generationMentionReference{}
	seen := map[string]bool{}

	for _, match := range generationDocumentMentionPattern.FindAllStringSubmatch(markdown, -1) {
		href := ""
		if len(match) > 2 && match[2] != "" {
			href = match[2]
		} else if len(match) > 3 {
			href = match[3]
		}
		reference, ok := generationMentionReferenceFromHref(href)
		if !ok {
			continue
		}
		reference.Title = generationUnescapeMentionLabel(match[1])
		key := reference.Kind + ":" + reference.DocumentID + ":" + reference.BlockID + ":" + reference.AssetID
		if seen[key] {
			continue
		}
		seen[key] = true
		references = append(references, reference)
	}

	return references
}

func generationMentionReferenceFromHref(href string) (generationMentionReference, bool) {
	href = strings.TrimSpace(href)
	if href == "" {
		return generationMentionReference{}, false
	}

	parsed, err := url.Parse(href)
	if err != nil {
		return generationMentionReference{}, false
	}
	switch parsed.Scheme {
	case "asset":
		assetID := decodeGenerationURLPart(parsed.Host)
		if assetID == "" {
			assetID = decodeGenerationURLPart(strings.Trim(parsed.Path, "/"))
		}
		if assetID == "" {
			return generationMentionReference{}, false
		}
		return generationMentionReference{
			AssetID:    assetID,
			DocumentID: assetID,
			Kind:       "asset",
		}, true
	case "mention":
		documentID := decodeGenerationURLPart(parsed.Host)
		blockID := strings.Trim(parsed.Path, "/")
		if blockID != "" {
			blockID = decodeGenerationURLPart(blockID)
		}
		if documentID == "" {
			return generationMentionReference{}, false
		}
		kind := "document"
		if blockID != "" || parsed.Query().Get("kind") == "section" {
			kind = "section"
		}
		return generationMentionReference{
			BlockID:    blockID,
			DocumentID: documentID,
			Kind:       kind,
		}, true
	default:
		return generationMentionReference{}, false
	}
}

func generationDocumentSectionByBlockID(document mediamcp.WorkspaceDocument, blockID string) (generationDocumentSection, bool) {
	blockID = strings.TrimSpace(blockID)
	if blockID == "" {
		return generationDocumentSection{}, false
	}

	lines := strings.Split(document.Content, "\n")
	headingIndex, headingLevel := generationDocumentSectionHeadingLine(document, lines, blockID)
	if headingIndex < 0 {
		return generationDocumentSection{}, false
	}

	endIndex := len(lines)
	fenced := generationFencedCodeLineMask(lines)
	for index := headingIndex + 1; index < len(lines); index++ {
		if fenced[index] {
			continue
		}
		match := generationDocumentHeadingPattern.FindStringSubmatch(lines[index])
		if len(match) == 0 || len(match[1]) > headingLevel {
			continue
		}
		endIndex = generationSectionBoundaryBeforeHeadingLine(lines, index)
		break
	}

	return generationDocumentSection{
		BlockID:  blockID,
		Markdown: strings.Join(lines[headingIndex:endIndex], "\n"),
	}, true
}

// generationDocumentSectionReference resolves a section by its stored id and
// falls back to a unique heading title when an older document still carries an
// id that was replaced by a chapter rewrite.
func generationDocumentSectionReference(document mediamcp.WorkspaceDocument, blockID, title string) (generationDocumentSection, string, bool) {
	if section, ok := generationDocumentSectionByBlockID(document, blockID); ok {
		return section, section.BlockID, true
	}

	title = strings.TrimSpace(title)
	if title == "" {
		return generationDocumentSection{}, "", false
	}

	matches := []generationDocumentSection{}
	for _, section := range generationDocumentSections(document) {
		if strings.TrimSpace(section.Title) == title {
			matches = append(matches, section)
		}
	}
	if len(matches) != 1 {
		return generationDocumentSection{}, "", false
	}
	return matches[0], matches[0].BlockID, true
}

func generationSingleDocumentSection(document mediamcp.WorkspaceDocument) (generationDocumentSection, bool) {
	sections := generationDocumentSections(document)
	if len(sections) != 1 {
		return generationDocumentSection{}, false
	}
	return sections[0], true
}

func generationDocumentSections(document mediamcp.WorkspaceDocument) []generationDocumentSection {
	lines := strings.Split(document.Content, "\n")
	fenced := generationFencedCodeLineMask(lines)
	occurrenceByHeading := map[string]int{}
	seenSectionIDs := map[string]bool{}
	sections := []generationDocumentSection{}

	for index, line := range lines {
		if fenced[index] {
			continue
		}
		title := generationDocumentSectionHeadingText(line)
		if title == "" {
			continue
		}
		level := generationDocumentSectionHeadingLevel

		key := strconv.Itoa(level) + "|" + title
		occurrenceByHeading[key]++
		sectionID := generationSectionIDBeforeHeadingLine(lines, index)
		blockID := ""
		if sectionID != "" && !seenSectionIDs[sectionID] {
			seenSectionIDs[sectionID] = true
			blockID = sectionID
		}
		if blockID == "" {
			blockID = createGenerationDocumentSectionBlockID(
				document.ID,
				level,
				occurrenceByHeading[key],
				title,
			)
		}
		section, ok := generationDocumentSectionByBlockID(document, blockID)
		if !ok {
			continue
		}
		section.Title = title
		sections = append(sections, section)
	}

	return sections
}

func generationDocumentSectionHeadingLine(document mediamcp.WorkspaceDocument, lines []string, blockID string) (int, int) {
	fenced := generationFencedCodeLineMask(lines)
	occurrenceByHeading := map[string]int{}
	seenSectionIDs := map[string]bool{}

	for index, line := range lines {
		if fenced[index] {
			continue
		}
		title := generationDocumentSectionHeadingText(line)
		if title == "" {
			continue
		}
		level := generationDocumentSectionHeadingLevel

		key := strconv.Itoa(level) + "|" + title
		occurrenceByHeading[key]++
		sectionID := generationSectionIDBeforeHeadingLine(lines, index)
		resolvedBlockID := ""
		if sectionID != "" && !seenSectionIDs[sectionID] {
			seenSectionIDs[sectionID] = true
			resolvedBlockID = sectionID
		}
		if resolvedBlockID == "" {
			resolvedBlockID = createGenerationDocumentSectionBlockID(
				document.ID,
				level,
				occurrenceByHeading[key],
				title,
			)
		}
		if resolvedBlockID == blockID {
			return index, level
		}
	}

	return -1, 0
}

func generationDocumentSectionHeadingText(line string) string {
	match := generationDocumentSectionHeadingPattern.FindStringSubmatch(line)
	if len(match) < 2 {
		return ""
	}
	return normalizeGenerationDocumentHeadingText(match[1])
}

// generationDocumentSectionHeadingLineText returns the raw heading line a
// section starts with, for example "## 镜01 4s｜檐雨·上弦". Section text starts
// at its heading, so the first non-blank line is the heading; anything else
// means the section has no level-2 heading to hand downstream.
func generationDocumentSectionHeadingLineText(markdown string) string {
	for _, line := range strings.Split(markdown, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		if generationDocumentSectionHeadingText(trimmed) == "" {
			return ""
		}
		return trimmed
	}
	return ""
}

// generationFencedCodeLineMask marks the lines that belong to a fenced code
// block, fence markers included. Section scanning uses it so an example heading
// written inside a fence is not mistaken for a real section boundary.
func generationFencedCodeLineMask(lines []string) []bool {
	mask := make([]bool, len(lines))
	fenceChar := byte(0)
	fenceLength := 0
	for index, line := range lines {
		char, count := generationFenceMarker(strings.TrimSpace(line))
		if fenceChar == 0 {
			if count < 3 {
				continue
			}
			fenceChar = char
			fenceLength = count
			mask[index] = true
			continue
		}
		mask[index] = true
		if char == fenceChar && count >= fenceLength {
			fenceChar = 0
			fenceLength = 0
		}
	}
	return mask
}

func generationFenceMarker(trimmed string) (byte, int) {
	if trimmed == "" {
		return 0, 0
	}
	char := trimmed[0]
	if char != '`' && char != '~' {
		return 0, 0
	}
	count := 0
	for count < len(trimmed) && trimmed[count] == char {
		count++
	}
	return char, count
}

func generationSectionIDBeforeHeadingLine(lines []string, headingIndex int) string {
	for index := headingIndex - 1; index >= 0; index-- {
		line := strings.TrimSpace(lines[index])
		if line == "" {
			continue
		}
		match := generationDocumentSectionIDCommentPattern.FindStringSubmatch(line)
		if len(match) < 2 {
			return ""
		}
		return strings.TrimSpace(match[1])
	}
	return ""
}

func generationSectionBoundaryBeforeHeadingLine(lines []string, headingIndex int) int {
	for index := headingIndex - 1; index >= 0; index-- {
		line := strings.TrimSpace(lines[index])
		if line == "" {
			continue
		}
		if generationDocumentSectionIDCommentPattern.MatchString(line) {
			return index
		}
		return headingIndex
	}
	return headingIndex
}

func stripGenerationSectionIDCommentLines(markdown string) string {
	lines := strings.Split(markdown, "\n")
	result := make([]string, 0, len(lines))
	for _, line := range lines {
		if generationDocumentSectionIDCommentPattern.MatchString(line) {
			continue
		}
		result = append(result, line)
	}
	return strings.Join(result, "\n")
}

func createGenerationDocumentSectionBlockID(documentID string, headingLevel int, headingOccurrence int, headingText string) string {
	raw := strings.Join([]string{
		documentID,
		strconv.Itoa(headingLevel),
		strconv.Itoa(headingOccurrence),
		normalizeGenerationDocumentHeadingText(headingText),
	}, "|")
	return "section-" + generationJSHashBase36(raw)
}

func generationJSHashBase36(value string) string {
	var hash int32
	for _, codeUnit := range utf16.Encode([]rune(value)) {
		hash = hash*31 + int32(codeUnit)
	}
	if hash < 0 {
		return strconv.FormatInt(-int64(hash), 36)
	}
	return strconv.FormatInt(int64(hash), 36)
}

func normalizeGenerationDocumentHeadingText(value string) string {
	return strings.Join(strings.Fields(strings.TrimSpace(value)), " ")
}

// generationNotificationTargetForDocumentSection derives the click-through
// target for a generation submitted from document context. Agent plans only
// carry documentId/sectionId, so without this the batch children complete with
// no notification record at all.
func generationNotificationTargetForDocumentSection(
	projectID string,
	document mediamcp.WorkspaceDocument,
	section generationDocumentSection,
) *GenerationNotificationTarget {
	blockID := strings.TrimSpace(section.BlockID)
	if blockID == "" {
		return nil
	}
	markdown := section.Markdown
	title := strings.TrimSpace(section.Title)
	if title == "" {
		for _, line := range strings.Split(markdown, "\n") {
			if heading := generationDocumentSectionHeadingText(line); heading != "" {
				title = heading
				break
			}
		}
	}
	plainText := strings.TrimSpace(stripGenerationDocumentImageLines(stripGenerationSectionIDCommentLines(markdown)))
	return &GenerationNotificationTarget{
		Kind:          "document-section",
		ProjectID:     projectID,
		DocumentID:    document.ID,
		DocumentTitle: document.Title,
		Section: GenerationNotificationSectionTarget{
			BlockID:           blockID,
			DocumentID:        document.ID,
			HeadingLevel:      generationDocumentSectionHeadingLevel,
			HeadingOccurrence: generationDocumentSectionOccurrence(document, blockID, title),
			HeadingText:       title,
			Markdown:          markdown,
			PlainText:         plainText,
			Prompt:            plainText,
		},
	}
}

func generationDocumentSectionOccurrence(document mediamcp.WorkspaceDocument, blockID string, title string) int {
	title = normalizeGenerationDocumentHeadingText(title)
	occurrence := 0
	for _, candidate := range generationDocumentSections(document) {
		if normalizeGenerationDocumentHeadingText(candidate.Title) == title {
			occurrence++
		}
		if candidate.BlockID == blockID {
			if occurrence > 0 {
				return occurrence
			}
			return 1
		}
	}
	return 1
}

func decodeGenerationURLPart(value string) string {
	decoded, err := url.PathUnescape(value)
	if err != nil {
		return strings.TrimSpace(value)
	}
	return strings.TrimSpace(decoded)
}
