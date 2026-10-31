package generation

import (
	"context"
	"encoding/base64"
	"fmt"
	"log/slog"
	"path/filepath"
	"strings"
	"time"

	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/media"
)

func (workflow *GenerationService) resolveGenerationReferences(
	route coregeneration.ModelRoute,
	request generationMessageRequest,
) ([]string, error) {
	sameFrame := sameLegacyFrameReference(request)
	if !route.SupportsReferenceURLs {
		hasExplicitReferences := len(request.ReferenceURLs) > 0 || len(request.ReferenceAssetIDs) > 0
		if hasExplicitReferences && (strings.HasPrefix(route.ID, "custom-") || route.Kind == coregeneration.KindImage) {
			return nil, fmt.Errorf("route %q does not support reference media", route.ID)
		}
		return []string{}, nil
	}

	references, referenceAssetIDs := splitReferenceURLs(request.ReferenceURLs)
	for _, assetID := range uniqueCompactStrings(append(referenceAssetIDs, request.ReferenceAssetIDs...)) {
		asset, ok, err := workflow.mediaAssets.Get(assetID)
		if err != nil {
			return nil, err
		}
		if !ok {
			return nil, fmt.Errorf("media asset %q was not found", assetID)
		}
		if asset.Kind == string(coregeneration.KindAudio) {
			if routeSupportsAudioReference(route) {
				reference, err := workflow.audioReferenceValue(asset)
				if err != nil {
					return nil, fmt.Errorf("reading media asset %q: %w", assetID, err)
				}
				references = append(references, reference)
			}
			if route.Kind == coregeneration.KindVideo {
				continue
			}
			return nil, fmt.Errorf("media asset %q is not a supported reference", assetID)
		}
		if asset.Kind != string(coregeneration.KindImage) && asset.Kind != string(coregeneration.KindVideo) {
			return nil, fmt.Errorf("media asset %q is not a supported reference", assetID)
		}
		if route.Kind == coregeneration.KindImage && asset.Kind != string(coregeneration.KindImage) {
			return nil, fmt.Errorf("media asset %q is not an image reference", assetID)
		}
		if asset.Kind == string(coregeneration.KindVideo) && route.Adapter != coregeneration.AdapterOpenRouterVideo {
			return nil, fmt.Errorf("media asset %q is not supported as a video reference for this route", assetID)
		}

		reference := asset.URL
		if route.Kind == coregeneration.KindImage && asset.Kind == string(coregeneration.KindImage) {
			reference, err = workflow.mediaAssets.CompressedImageDataURIValue(
				asset,
				media.DefaultReferenceImageCompressionOptions(),
			)
		} else {
			reference, err = workflow.mediaAssets.DataURIValue(asset)
		}
		if err != nil {
			return nil, fmt.Errorf("reading media asset %q: %w", assetID, err)
		}
		references = append(references, reference)
	}

	if sameFrame && len(references) == 1 {
		references = append(references, references[0])
	}
	return references, nil
}

// sameLegacyFrameReference preserves the two positional slots when a user selects
// the same image for both endpoints; typed references already carry their roles.
func sameLegacyFrameReference(request generationMessageRequest) bool {
	mode, _ := request.Params["videoMode"].(string)
	if mode != "startEndRequired" || len(request.ReferenceMedia) != 0 {
		return false
	}
	urls, ids := CompactStrings(request.ReferenceURLs), CompactStrings(request.ReferenceAssetIDs)
	return len(urls) == 2 && len(ids) == 0 && urls[0] == urls[1] ||
		len(ids) == 2 && len(urls) == 0 && ids[0] == ids[1]
}

func (workflow *GenerationService) generationRequestFromMessage(payload GenerationMessageRequest, route coregeneration.ModelRoute, referenceURLs []string) (coregeneration.Request, error) {
	request := GenerationRequestFromMessage(payload, route, referenceURLs)
	if len(payload.ReferenceMedia) == 0 {
		return request, nil
	}
	if !route.SupportsReferenceURLs {
		return coregeneration.Request{}, fmt.Errorf("该模型不支持参考素材")
	}
	request.ReferenceMedia = append([]coregeneration.ReferenceMedia(nil), payload.ReferenceMedia...)
	for index, reference := range request.ReferenceMedia {
		if reference.URL == "" && reference.Base64 == "" {
			return coregeneration.Request{}, fmt.Errorf("参考素材 %d 缺少内容", index+1)
		}
		if reference.Role != "" && reference.Role != coregeneration.ReferenceRoleReference && reference.Role != coregeneration.ReferenceRoleFirstFrame && reference.Role != coregeneration.ReferenceRoleLastFrame {
			return coregeneration.Request{}, fmt.Errorf("参考素材角色无效")
		}
		if assetID := libraryAssetIDFromGenerationAssetURL(reference.URL); assetID != "" {
			if workflow.mediaAssets == nil {
				return coregeneration.Request{}, fmt.Errorf("素材库不可用")
			}
			asset, found, err := workflow.mediaAssets.Get(assetID)
			if err != nil {
				return coregeneration.Request{}, err
			}
			if !found {
				return coregeneration.Request{}, fmt.Errorf("media asset %q was not found", assetID)
			}
			if reference.Kind != "" && string(reference.Kind) != asset.Kind {
				return coregeneration.Request{}, fmt.Errorf("参考素材类型与素材库不一致")
			}
			reference.Kind = coregeneration.Kind(asset.Kind)
			reference.MIMEType = asset.MIMEType
			if reference.Kind == coregeneration.KindAudio {
				reference.URL, err = workflow.audioReferenceValue(asset)
			} else if route.Kind == coregeneration.KindImage && reference.Kind == coregeneration.KindImage {
				reference.URL, err = workflow.mediaAssets.CompressedImageDataURIValue(asset, media.DefaultReferenceImageCompressionOptions())
			} else {
				reference.URL, err = workflow.mediaAssets.DataURIValue(asset)
			}
			if err != nil {
				return coregeneration.Request{}, fmt.Errorf("reading media asset %q: %w", assetID, err)
			}
		}
		if reference.Kind != coregeneration.KindImage && reference.Kind != coregeneration.KindVideo && reference.Kind != coregeneration.KindAudio {
			return coregeneration.Request{}, fmt.Errorf("参考素材类型无效")
		}
		if (reference.Role == coregeneration.ReferenceRoleFirstFrame || reference.Role == coregeneration.ReferenceRoleLastFrame) && reference.Kind != coregeneration.KindImage {
			return coregeneration.Request{}, fmt.Errorf("首尾帧必须是图片")
		}
		request.ReferenceMedia[index] = reference
	}
	return request, nil
}

func routeSupportsAudioReference(route coregeneration.ModelRoute) bool {
	return route.Kind == coregeneration.KindVideo &&
		(route.Adapter == coregeneration.AdapterJimengCLIVideo ||
			route.Adapter == coregeneration.AdapterPippitCLIVideo)
}

func (workflow *GenerationService) audioReferenceValue(asset media.MediaAsset) (string, error) {
	if strings.TrimSpace(asset.FilePath) != "" {
		return workflow.mediaAssets.DataURIValue(asset)
	}

	if reference, ok, err := workflow.voicePreviewReferenceValue(asset); err != nil {
		return "", err
	} else if ok {
		return reference, nil
	}

	for _, value := range []string{asset.SourceURL, asset.URL} {
		value = strings.TrimSpace(value)
		if isProviderReadableReferenceValue(value) {
			return value, nil
		}
	}

	return "", fmt.Errorf("audio asset has no readable file or reference URL")
}

func (workflow *GenerationService) voicePreviewReferenceValue(asset media.MediaAsset) (string, bool, error) {
	for _, value := range []string{asset.URL, asset.SourceURL} {
		routeID, voiceID, ok := generationVoicePreviewRouteAndVoiceFromURL(value)
		if !ok {
			continue
		}

		preview, data, found, err := workflow.GenerationVoicePreviewContent(routeID, voiceID)
		if err != nil || !found {
			return "", found, err
		}

		mimeType := strings.TrimSpace(firstNonEmpty(preview.MIMEType, asset.MIMEType, "audio/mpeg"))
		return "data:" + mimeType + ";base64," + base64.StdEncoding.EncodeToString(data), true, nil
	}
	return "", false, nil
}

func isProviderReadableReferenceValue(value string) bool {
	value = strings.TrimSpace(value)
	lower := strings.ToLower(value)
	return strings.HasPrefix(lower, "data:") ||
		strings.HasPrefix(lower, "http://") ||
		strings.HasPrefix(lower, "https://") ||
		strings.HasPrefix(lower, "file://") ||
		filepath.IsAbs(value)
}

func splitReferenceURLs(values []string) ([]string, []string) {
	referenceURLs := []string{}
	assetIDs := []string{}
	seenReferenceURLs := map[string]struct{}{}
	seenAssetIDs := map[string]struct{}{}

	for _, value := range CompactStrings(values) {
		if assetID := libraryAssetIDFromGenerationAssetURL(value); assetID != "" {
			if _, exists := seenAssetIDs[assetID]; exists {
				continue
			}

			seenAssetIDs[assetID] = struct{}{}
			assetIDs = append(assetIDs, assetID)
			continue
		}

		if _, exists := seenReferenceURLs[value]; exists {
			continue
		}

		seenReferenceURLs[value] = struct{}{}
		referenceURLs = append(referenceURLs, value)
	}

	return referenceURLs, assetIDs
}

func uniqueCompactStrings(values []string) []string {
	result := []string{}
	seen := map[string]struct{}{}
	for _, value := range CompactStrings(values) {
		if _, exists := seen[value]; exists {
			continue
		}

		seen[value] = struct{}{}
		result = append(result, value)
	}

	return result
}

func (workflow *GenerationService) cacheGenerationResponseAssets(
	ctx context.Context,
	response coregeneration.Response,
	projectID string,
) coregeneration.Response {
	return workflow.cacheGenerationResponseAssetsWithOptions(ctx, response, generationMediaSaveOptions(projectID, "", ""))
}

func (workflow *GenerationService) cacheGenerationResponseAssetsForScope(
	ctx context.Context,
	response coregeneration.Response,
	projectID string,
	conversationID string,
) coregeneration.Response {
	return workflow.cacheGenerationResponseAssetsWithOptions(ctx, response, generationMediaSaveOptions(projectID, conversationID, ""))
}

func (workflow *GenerationService) cacheGenerationResponseAssetsForTask(
	ctx context.Context,
	response coregeneration.Response,
	task generationTaskRecord,
) coregeneration.Response {
	return workflow.cacheGenerationResponseAssetsWithOptions(ctx, response, generationMediaSaveOptionsWithTitle(
		workflow.projectIDForTask(task),
		task.ConversationID,
		task.SectionID,
		generationAssetTitleFromTask(task),
	))
}

func (workflow *GenerationService) cacheGenerationResponseAssetsWithOptions(
	ctx context.Context,
	response coregeneration.Response,
	options media.MediaAssetSaveOptions,
) coregeneration.Response {
	if workflow.mediaAssets == nil || len(response.Assets) == 0 {
		return response
	}

	// 生成结果落库不能跟着调用方请求的生命周期走：MCP/HTTP 请求返回后 ctx 会被取消，
	// 远程图片还在下载就会报 context deadline exceeded，任务 completed 却没有资产。
	cacheCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Minute)
	defer cancel()

	warnings := []string{}
	for index, asset := range response.Assets {
		cached, err := workflow.cacheGenerationAsset(cacheCtx, asset, options)
		if err != nil && isHTTPGenerationAssetURL(asset.URL) {
			// 大图慢下载或网络抖动：脱离请求上下文再试一次。
			cached, err = workflow.cacheGenerationAsset(cacheCtx, asset, options)
		}
		if err != nil {
			linked, linkErr := workflow.linkUncachedGenerationAsset(asset, options)
			if linkErr != nil {
				warnings = append(warnings, err.Error())
				slog.Warn(
					"generation asset cache failed",
					"response_id", response.ID,
					"model", response.Model,
					"asset_kind", asset.Kind,
					"asset_url", asset.URL,
					"error", err,
				)
				continue
			}
			// 下载失败但图片已经生成：保留远程地址作为可见资产，避免把结果直接丢掉。
			warnings = append(warnings, fmt.Sprintf("本地素材缓存失败，已保留远程地址：%v", err))
			slog.Warn(
				"generation asset cache fell back to remote url",
				"response_id", response.ID,
				"asset_url", asset.URL,
				"error", err,
			)
			cached = linked
		}
		if cached.ID == "" {
			continue
		}

		response.Assets[index].URL = cached.URL
		response.Assets[index].Base64 = ""
		response.Assets[index].MIMEType = cached.MIMEType
		if response.Assets[index].Metadata == nil {
			response.Assets[index].Metadata = map[string]any{}
		}
		response.Assets[index].Metadata["asset_id"] = cached.ID
		if cached.DownloadPath != "" {
			response.Assets[index].Metadata["download_path"] = cached.DownloadPath
		}
		if cached.PosterURL != "" {
			response.Assets[index].Metadata["poster_url"] = cached.PosterURL
		}
	}
	if len(warnings) > 0 {
		if response.Metadata == nil {
			response.Metadata = map[string]any{}
		}
		response.Metadata["asset_cache_warnings"] = warnings
	}

	return response
}

func (workflow *GenerationService) linkUncachedGenerationAsset(
	asset coregeneration.Asset,
	options media.MediaAssetSaveOptions,
) (media.MediaAsset, error) {
	if !isHTTPGenerationAssetURL(asset.URL) {
		return media.MediaAsset{}, fmt.Errorf("generated asset url is not downloadable")
	}
	return workflow.mediaAssets.SaveLinkedAssetWithOptions(
		string(asset.Kind),
		asset.URL,
		"",
		asset.MIMEType,
		options,
	)
}

func isHTTPGenerationAssetURL(value string) bool {
	value = strings.ToLower(strings.TrimSpace(value))
	return strings.HasPrefix(value, "http://") || strings.HasPrefix(value, "https://")
}

// CacheGenerationResponseAssets stores generated assets in the local media store when possible.
func (workflow *GenerationService) CacheGenerationResponseAssets(
	ctx context.Context,
	response coregeneration.Response,
) coregeneration.Response {
	return workflow.cacheGenerationResponseAssets(ctx, response, "")
}

func (workflow *GenerationService) cacheGenerationAsset(
	ctx context.Context,
	asset coregeneration.Asset,
	options media.MediaAssetSaveOptions,
) (media.MediaAsset, error) {
	kind := string(asset.Kind)
	if asset.Base64 != "" {
		cached, err := workflow.mediaAssets.SaveBase64WithOptions(kind, asset.MIMEType, asset.Base64, "", options)
		if err != nil {
			return media.MediaAsset{}, fmt.Errorf("saving base64 asset: %w", err)
		}

		return cached, nil
	}
	if asset.URL == "" || isLocalMediaAssetURL(asset.URL) {
		return media.MediaAsset{}, nil
	}
	if strings.HasPrefix(strings.ToLower(strings.TrimSpace(asset.URL)), "data:") {
		cached, err := workflow.mediaAssets.SaveBase64WithOptions(kind, asset.MIMEType, asset.URL, "", options)
		if err != nil {
			return media.MediaAsset{}, fmt.Errorf("saving data uri asset: %w", err)
		}

		return cached, nil
	}
	if !strings.HasPrefix(strings.ToLower(strings.TrimSpace(asset.URL)), "http://") &&
		!strings.HasPrefix(strings.ToLower(strings.TrimSpace(asset.URL)), "https://") {
		return media.MediaAsset{}, fmt.Errorf("unsupported generated asset url %q", asset.URL)
	}

	cached, err := workflow.mediaAssets.SaveRemoteAssetWithOptions(ctx, kind, asset.URL, options)
	if err != nil {
		return media.MediaAsset{}, fmt.Errorf("caching remote asset: %w", err)
	}

	cached = workflow.renameCachedGenerationAsset(cached, options, asset.URL)
	return cached, nil
}

func (workflow *GenerationService) renameCachedGenerationAsset(
	cached media.MediaAsset,
	options media.MediaAssetSaveOptions,
	sourceURL string,
) media.MediaAsset {
	filename := strings.TrimSpace(options.Filename)
	if workflow == nil ||
		workflow.mediaAssets == nil ||
		filename == "" ||
		cached.ID == "" ||
		strings.TrimSpace(cached.SourceURL) != strings.TrimSpace(sourceURL) {
		return cached
	}
	if filepath.Ext(filename) == "" {
		filename += filepath.Ext(cached.Filename)
	}
	if cached.Filename == filename {
		return cached
	}
	updated, ok, err := workflow.mediaAssets.UpdateFilename(cached.ID, filename)
	if err != nil || !ok {
		return cached
	}
	return updated
}

func isLocalMediaAssetURL(value string) bool {
	return libraryAssetIDFromGenerationAssetURL(value) != ""
}

func generationMediaSaveOptions(projectID string, conversationID string, sectionID string) media.MediaAssetSaveOptions {
	source := media.MediaSourceGeneration
	if strings.TrimSpace(projectID) == "" && strings.TrimSpace(conversationID) != "" {
		source = media.MediaSourceToolbox
	}
	return media.MediaAssetSaveOptions{
		ProjectID:      projectID,
		Source:         source,
		ConversationID: conversationID,
		SectionID:      sectionID,
	}
}

func generationMediaSaveOptionsWithTitle(projectID string, conversationID string, sectionID string, assetTitle string) media.MediaAssetSaveOptions {
	options := generationMediaSaveOptions(projectID, conversationID, sectionID)
	options.Filename = strings.TrimSpace(assetTitle)
	return options
}

func (workflow *GenerationService) saveGenerationBase64Asset(kind string, mimeType string, value string, sourceURL string, projectID string, conversationID string) (media.MediaAsset, error) {
	return workflow.mediaAssets.SaveBase64WithOptions(kind, mimeType, value, sourceURL, generationMediaSaveOptions(projectID, conversationID, ""))
}

func (workflow *GenerationService) saveGenerationRemoteAsset(ctx context.Context, kind string, remoteURL string, projectID string, conversationID string) (media.MediaAsset, error) {
	return workflow.mediaAssets.SaveRemoteAssetWithOptions(ctx, kind, remoteURL, generationMediaSaveOptions(projectID, conversationID, ""))
}

func (workflow *GenerationService) projectIDForConversation(conversationID string) string {
	if workflow == nil || workflow.generationTasks == nil {
		return ""
	}
	conversation, ok, err := workflow.generationTasks.GetConversation(strings.TrimSpace(conversationID))
	if err != nil || !ok {
		return ""
	}
	return GenerationProjectIDFromScopeID(conversation.ScopeID)
}

func (workflow *GenerationService) projectIDForTask(task generationTaskRecord) string {
	if projectID := GenerationProjectIDForRequest(task.ProjectID, ""); projectID != "" {
		return projectID
	}
	return workflow.projectIDForConversation(task.ConversationID)
}

func (workflow *GenerationService) studioSessionIDForConversation(conversation GenerationConversationRecord, projectID string) string {
	if strings.TrimSpace(projectID) != "" || !isFileBackedGenerationConversation(conversation) {
		return ""
	}
	return domain.CleanProjectID(conversation.ID)
}

func (workflow *GenerationService) studioDirForSessionID(sessionID string) string {
	if workflow == nil || workflow.generationTasks == nil {
		return ""
	}
	conversation, ok, err := workflow.generationTasks.GetConversation(domain.CleanProjectID(sessionID))
	if err != nil || !ok {
		return ""
	}
	return workflow.ensureStudioSessionDir(conversation)
}

func (workflow *GenerationService) studioSessionIDForTask(task generationTaskRecord) string {
	if workflow == nil || workflow.generationTasks == nil {
		return ""
	}
	if workflow.projectIDForTask(task) != "" {
		return ""
	}
	conversation, ok, err := workflow.generationTasks.GetConversation(strings.TrimSpace(task.ConversationID))
	if err != nil || !ok {
		return ""
	}
	return workflow.studioSessionIDForConversation(conversation, "")
}
