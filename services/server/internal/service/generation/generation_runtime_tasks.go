package generation

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/media"
)

// GetGenerationVideo polls one generation task for HTTP handlers; the legacy
// method name is retained for API compatibility.
func (workflow *GenerationService) GetGenerationVideo(ctx context.Context, id string) (generationMessageResponse, int, error) {
	storedTask, found, err := workflow.generationTasks.Get(id)
	if err != nil {
		return generationMessageResponse{}, http.StatusInternalServerError, err
	}
	if found {
		pollID := GenerationTaskProviderPollID(storedTask)
		if pollID == "" {
			return GenerationResponseFromTask(storedTask), http.StatusOK, nil
		}
		id = pollID
	}

	provider, err := workflow.newGenerationProviderForStoredTask(id, storedTask, found)
	if err != nil {
		return generationMessageResponse{}, http.StatusServiceUnavailable, err
	}

	pollCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()

	response, err := provider.Get(pollCtx, id)
	if err != nil {
		if found {
			_ = workflow.generationTasks.RecordError(id, err)
			_ = workflow.generationTasks.RecordAttempt(id, "poll", storedTask.Status, "Manual status check failed.", err)
		}
		return generationMessageResponse{}, http.StatusBadGateway, err
	}
	projectID := ""
	if found {
		projectID = workflow.projectIDForTask(storedTask)
	}
	if found {
		response = workflow.cacheGenerationResponseAssetsForTask(ctx, response, storedTask)
	} else {
		response = workflow.cacheGenerationResponseAssetsForScope(ctx, response, projectID, "")
	}

	responseKind := string(coregeneration.KindVideo)
	if found {
		responseKind = storedTask.Kind
	}
	messageResponse := GenerationResponseFromCore(response, responseKind)
	if found {
		messageResponse.ID = storedTask.ID
		storedTask = GenerationTaskWithMessage(storedTask, messageResponse)
		if err := workflow.generationTasks.Upsert(storedTask); err != nil {
			messageResponse.Message = AppendStorageWarning(messageResponse.Message, err)
		} else {
			workflow.syncGenerationNotificationTask(storedTask)
			_ = workflow.generationTasks.RecordAttempt(storedTask.ID, "poll", messageResponse.Status, messageResponse.Message, nil)
		}
	}

	return messageResponse, http.StatusOK, nil
}

// ReconcileGenerationTask polls an already-submitted task through a current
// provider route. It never calls Generate, so an upstream task that already
// exists cannot be submitted or charged a second time.
func (workflow *GenerationService) ReconcileGenerationTask(ctx context.Context, id string, routeID string) (generationMessageResponse, int, error) {
	task, found, err := workflow.generationTasks.Get(strings.TrimSpace(id))
	if err != nil {
		return generationMessageResponse{}, http.StatusInternalServerError, err
	}
	if !found {
		return generationMessageResponse{}, http.StatusNotFound, fmt.Errorf("generation task not found")
	}
	if strings.EqualFold(strings.TrimSpace(task.Status), "completed") && len(task.Assets) > 0 {
		return GenerationResponseFromTask(task), http.StatusOK, nil
	}
	pollID := GenerationTaskProviderPollID(task)
	if pollID == "" {
		return generationMessageResponse{}, http.StatusBadRequest, fmt.Errorf("任务没有可拉取的供应商任务 ID")
	}
	routeID = strings.TrimSpace(routeID)
	if routeID == "" {
		return generationMessageResponse{}, http.StatusBadRequest, fmt.Errorf("routeId 不能为空")
	}
	route, err := workflow.resolveGenerationRoute(generationMessageRequest{RouteID: routeID})
	if err != nil {
		return generationMessageResponse{}, http.StatusBadRequest, err
	}
	if string(route.Kind) != strings.TrimSpace(task.Kind) {
		return generationMessageResponse{}, http.StatusConflict, fmt.Errorf("供应商路由类型与任务不一致")
	}
	if task.Model != "" && route.Model != "" && route.Model != task.Model {
		return generationMessageResponse{}, http.StatusConflict, fmt.Errorf("供应商路由模型与任务不一致")
	}
	if !IsAsyncMediaRoute(route) {
		return generationMessageResponse{}, http.StatusBadRequest, fmt.Errorf("供应商路由不是可轮询的异步任务")
	}

	provider, err := workflow.newGenerationProvider(route)
	if err != nil {
		_ = workflow.generationTasks.RecordAttempt(task.ID, "reconcile", task.Status, "重新拉取所需供应商未配置。", err)
		return generationMessageResponse{}, http.StatusServiceUnavailable, err
	}

	pollCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	response, err := provider.Get(pollCtx, pollID)
	if err != nil {
		_ = workflow.generationTasks.RecordAttempt(task.ID, "reconcile", task.Status, "重新拉取任务失败。", err)
		return generationMessageResponse{}, http.StatusBadGateway, err
	}
	if strings.EqualFold(strings.TrimSpace(response.Status), "completed") && len(response.Assets) == 0 {
		err := fmt.Errorf("上游任务已完成，但没有返回可下载素材")
		_ = workflow.generationTasks.RecordAttempt(task.ID, "reconcile", task.Status, "重新拉取任务失败。", err)
		return generationMessageResponse{}, http.StatusBadGateway, err
	}

	response = workflow.cacheGenerationResponseAssetsForTask(ctx, response, task)
	messageResponse := GenerationResponseFromCore(response, task.Kind)
	messageResponse.ID = task.ID
	updatedTask := GenerationTaskWithMessage(task, messageResponse)
	if updatedTask.ProviderTaskID == "" {
		updatedTask.ProviderTaskID = pollID
	}
	existed, err := workflow.generationTasks.UpsertExisting(updatedTask)
	if err != nil {
		return generationMessageResponse{}, http.StatusInternalServerError, err
	}
	if !existed {
		return generationMessageResponse{}, http.StatusNotFound, fmt.Errorf("generation task not found")
	}
	workflow.syncGenerationNotificationTask(updatedTask)
	_ = workflow.generationTasks.RecordAttempt(task.ID, "reconcile", messageResponse.Status, "已使用当前供应商配置重新拉取已提交任务。", nil)
	return messageResponse, http.StatusOK, nil
}

// RetryGenerationTask retries a generation task for HTTP handlers.
func (workflow *GenerationService) RetryGenerationTask(ctx context.Context, id string) (generationMessageResponse, int, error) {
	task, ok, err := workflow.generationTasks.Get(id)
	if err != nil {
		return generationMessageResponse{}, http.StatusInternalServerError, err
	}
	if !ok {
		return generationMessageResponse{}, http.StatusNotFound, fmt.Errorf("generation task not found")
	}
	projectID := workflow.projectIDForTask(task)

	payload := generationMessageRequest{
		BatchID:           task.BatchID,
		BatchItemID:       task.BatchItemID,
		BatchIndex:        task.BatchIndex,
		Kind:              task.Kind,
		ConversationID:    task.ConversationID,
		RouteID:           task.RouteID,
		FamilyID:          task.FamilyID,
		VersionID:         task.VersionID,
		Provider:          task.Provider,
		ModelID:           task.ModelID,
		Model:             task.Model,
		ProjectID:         task.ProjectID,
		SectionID:         task.SectionID,
		CapabilityID:      task.CapabilityID,
		ResourceType:      task.ResourceType,
		Prompt:            task.Prompt,
		SourceRefs:        task.SourceRefs,
		AssetTitle:        generationAssetTitleFromTask(task),
		ReferenceURLs:     task.ReferenceURLs,
		ReferenceMedia:    task.ReferenceMedia,
		ReferenceAssetIDs: task.ReferenceAssetIDs,
		Params:            task.Params,
	}
	if status, err := workflow.authorizeContentUse(ctx, "call", payload.SourceRefs); err != nil {
		_ = workflow.generationTasks.RecordAttempt(task.ID, "retry", task.Status, "技能包权益校验失败。", err)
		return generationMessageResponse{}, status, err
	}
	// Promote a legacy result-derived title into the retry request so later
	// status transitions keep the same user-facing task summary.
	task.Params = generationParamsWithAssetTitle(task.Params, payload.AssetTitle)
	payload.ProjectName = workflow.generationProjectName(payload.ProjectID)

	route, err := workflow.resolveGenerationRoute(payload)
	if err != nil {
		return generationMessageResponse{}, http.StatusBadRequest, err
	}
	payload.Kind = string(route.Kind)
	payload.RouteID = route.ID
	payload.FamilyID = route.FamilyID
	payload.VersionID = route.VersionID
	payload.Provider = route.Provider
	if payload.Model == "" {
		payload.Model = route.Model
	}
	if payload.ModelID == "" {
		payload.ModelID = route.LegacyModelID
	}
	if upgraded, err := coregeneration.UpgradeLegacyRouteParams(route, payload.Params); err == nil {
		payload.Params = upgraded
	}
	if err := validateGenerationStoryboardTiming(payload, route); err != nil {
		return generationMessageResponse{}, http.StatusBadRequest, err
	}
	if err := workflow.requireGenerationRouteConfigured(route); err != nil {
		_ = workflow.generationTasks.RecordAttempt(task.ID, "retry", task.Status, "重试所需供应商未配置。", err)
		return generationMessageResponse{}, http.StatusServiceUnavailable, err
	}

	referenceURLs, err := workflow.resolveGenerationReferences(route, payload)
	if err != nil {
		return generationMessageResponse{}, http.StatusBadRequest, err
	}
	payload.Model = generationModelForReferences(route, payload.Model, referenceURLs)
	task.Model = payload.Model

	generationRequest, err := workflow.generationRequestFromMessage(payload, route, referenceURLs)
	if err != nil {
		return generationMessageResponse{}, http.StatusBadRequest, err
	}
	generationRequest.Prompt = workflow.providerPromptForGeneration(route, payload)
	if err := coregeneration.ValidateRequestForRoute(generationRequest, route); err != nil {
		return generationMessageResponse{}, http.StatusBadRequest, err
	}
	provider, err := workflow.newGenerationProvider(route)
	if err != nil {
		_ = workflow.generationTasks.RecordAttempt(task.ID, "retry", task.Status, "重试所需供应商未配置。", err)
		return generationMessageResponse{}, http.StatusServiceUnavailable, err
	}
	if ShouldSubmitGenerationInBackground(route) {
		messageResponse := SubmittingGenerationResponse(task.ID, coregeneration.Kind(payload.Kind))
		shouldSubmit := true
		var nextTask GenerationTaskRecord
		if shouldQueueJimengSeedanceSubmission(route) {
			workflow.jimengSeedanceQueueMu.Lock()
			queueBlocked, queueErr := workflow.jimengSeedanceSubmissionQueueBlocked(task.ID)
			if queueErr != nil {
				workflow.jimengSeedanceQueueMu.Unlock()
				return generationMessageResponse{}, http.StatusInternalServerError, queueErr
			}
			if queueBlocked {
				messageResponse = QueuedGenerationResponse(task.ID, coregeneration.Kind(payload.Kind))
				shouldSubmit = false
			}
			nextTask = GenerationTaskWithMessage(task, messageResponse)
			nextTask.ProviderTaskID = ""
			if err := workflow.generationTasks.Upsert(nextTask); err != nil {
				workflow.jimengSeedanceQueueMu.Unlock()
				return generationMessageResponse{}, http.StatusInternalServerError, err
			}
			workflow.jimengSeedanceQueueMu.Unlock()
		} else {
			nextTask = GenerationTaskWithMessage(task, messageResponse)
			nextTask.ProviderTaskID = ""
			if err := workflow.generationTasks.Upsert(nextTask); err != nil {
				return generationMessageResponse{}, http.StatusInternalServerError, err
			}
		}
		workflow.syncGenerationNotificationTask(nextTask)
		_ = workflow.generationTasks.RecordAttempt(task.ID, "retry", messageResponse.Status, messageResponse.Message, nil)
		if shouldSubmit {
			go workflow.submitPendingGeneration(context.Background(), nextTask, provider, generationRequest, "retry", projectID, nextTask.ConversationID)
		}
		return messageResponse, http.StatusOK, nil
	}
	if ShouldRunGenerationInBackground(route) {
		messageResponse := SubmittedGenerationResponse(task.ID, coregeneration.Kind(payload.Kind))
		nextTask := GenerationTaskWithMessage(task, messageResponse)
		if err := workflow.generationTasks.Upsert(nextTask); err != nil {
			return generationMessageResponse{}, http.StatusInternalServerError, err
		}
		workflow.syncGenerationNotificationTask(nextTask)
		_ = workflow.generationTasks.RecordAttempt(task.ID, "retry", messageResponse.Status, messageResponse.Message, nil)
		go workflow.completeSubmittedGeneration(context.Background(), nextTask, provider, generationRequest, "retry", projectID, nextTask.ConversationID)
		return messageResponse, http.StatusOK, nil
	}

	runCtx, cancel := context.WithTimeout(ctx, generationRequestTimeout)
	defer cancel()

	response, err := workflow.generateWithProvider(
		runCtx,
		provider,
		generationRequest,
		generationProviderLogContext{Action: "retry", TaskID: task.ID},
	)
	if err != nil {
		messageResponse := FailedGenerationResponse(task.ID, err)
		nextTask := GenerationTaskWithMessage(task, messageResponse)
		if saveErr := workflow.generationTasks.Upsert(nextTask); saveErr != nil {
			messageResponse.Message = AppendStorageWarning(messageResponse.Message, saveErr)
		} else {
			workflow.syncGenerationNotificationTask(nextTask)
			_ = workflow.generationTasks.RecordAttempt(task.ID, "retry", messageResponse.Status, messageResponse.Message, err)
		}
		return messageResponse, http.StatusOK, nil
	}
	response = workflow.cacheGenerationResponseAssetsForTask(ctx, response, task)

	messageResponse := GenerationResponseFromCore(response, payload.Kind)
	if ShouldPersistGenerationTask(route) {
		nextTask := GenerationTaskFromMessage(payload, route, messageResponse)
		if err := workflow.generationTasks.Upsert(nextTask); err != nil {
			messageResponse.Message = AppendStorageWarning(messageResponse.Message, err)
		} else {
			workflow.syncGenerationNotificationTask(nextTask)
			_ = workflow.generationTasks.RecordAttempt(nextTask.ID, "retry", messageResponse.Status, messageResponse.Message, nil)
			if nextTask.ID != task.ID {
				_ = workflow.generationTasks.RecordAttempt(task.ID, "retry", messageResponse.Status, "Retry created "+nextTask.ID, nil)
			}
		}
	}

	return messageResponse, http.StatusOK, nil
}

func (workflow *GenerationService) generationRequestForTask(
	ctx context.Context,
	task generationTaskRecord,
	route coregeneration.ModelRoute,
) (coregeneration.Request, error) {
	payload := generationMessageRequest{
		Kind:              task.Kind,
		RouteID:           route.ID,
		FamilyID:          route.FamilyID,
		VersionID:         route.VersionID,
		Provider:          route.Provider,
		ModelID:           task.ModelID,
		Model:             task.Model,
		ProjectID:         task.ProjectID,
		DocumentID:        task.DocumentID,
		ConversationID:    task.ConversationID,
		Prompt:            task.Prompt,
		SourceRefs:        task.SourceRefs,
		AssetTitle:        generationAssetTitleFromTask(task),
		ReferenceURLs:     task.ReferenceURLs,
		ReferenceMedia:    task.ReferenceMedia,
		ReferenceAssetIDs: task.ReferenceAssetIDs,
		Params:            task.Params,
	}
	if _, err := workflow.authorizeContentUse(ctx, "call", payload.SourceRefs); err != nil {
		return coregeneration.Request{}, err
	}
	payload.ProjectName = workflow.generationProjectName(payload.ProjectID)
	if payload.Model == "" {
		payload.Model = route.Model
	}
	if payload.ModelID == "" {
		payload.ModelID = route.LegacyModelID
	}
	if upgraded, err := coregeneration.UpgradeLegacyRouteParams(route, payload.Params); err == nil {
		payload.Params = upgraded
	}
	referenceURLs, err := workflow.resolveGenerationReferences(route, payload)
	if err != nil {
		return coregeneration.Request{}, err
	}
	request, err := workflow.generationRequestFromMessage(payload, route, referenceURLs)
	if err != nil {
		return coregeneration.Request{}, err
	}
	request.Prompt = workflow.providerPromptForGeneration(route, payload)
	if err := coregeneration.ValidateRequestForRoute(request, route); err != nil {
		return coregeneration.Request{}, err
	}
	return request, nil
}

// ErrInvalidGenerationTaskQuery identifies invalid task history filters.
var ErrInvalidGenerationTaskQuery = errors.New("invalid generation task query")

// ListGenerationTasks lists generation tasks for HTTP handlers.
func (workflow *GenerationService) ListGenerationTasks(query GenerationTaskListQuery) (generationTasksResponse, error) {
	batchID := strings.TrimSpace(query.BatchID)
	kind := strings.TrimSpace(query.Kind)
	if kind != "" && !isSupportedGenerationConversationKind(kind) {
		return generationTasksResponse{}, fmt.Errorf("%w: unsupported generation kind", ErrInvalidGenerationTaskQuery)
	}
	conversationID := strings.TrimSpace(query.ConversationID)
	projectID := strings.TrimSpace(query.ProjectID)
	hasScopeFilter := strings.TrimSpace(query.ScopeID) != ""
	scopeID := NormalizeGenerationConversationScopeID(query.ScopeID)
	includeLegacyDefault := false
	listOptions := generationTaskListOptions(query.Limit, query.Offset)
	if batchID != "" {
		tasks, err := workflow.generationTasks.ListByBatch(batchID)
		if err != nil {
			return generationTasksResponse{}, err
		}
		filtered := make([]GenerationTaskRecord, 0, len(tasks))
		for _, task := range tasks {
			if projectID != "" && strings.TrimSpace(task.ProjectID) != projectID {
				continue
			}
			if kind != "" && strings.TrimSpace(task.Kind) != kind {
				continue
			}
			if conversationID != "" && strings.TrimSpace(task.ConversationID) != conversationID {
				continue
			}
			filtered = append(filtered, task)
		}
		start := min(max(query.Offset, 0), len(filtered))
		end := len(filtered)
		if query.Limit > 0 {
			end = min(start+query.Limit, end)
		}
		return generationTasksResponse{Tasks: GenerationTasksForClient(filtered[start:end])}, nil
	} else if projectID != "" && conversationID == "" {
		tasks, err := workflow.generationTasks.ListByProject(kind, projectID, listOptions)
		if err != nil {
			return generationTasksResponse{}, err
		}
		return generationTasksResponse{Tasks: GenerationTasksForClient(tasks)}, nil
	} else if conversationID != "" {
		if kind == "" {
			stored, found, err := workflow.generationTasks.GetConversation(conversationID)
			if err != nil {
				return generationTasksResponse{}, err
			}
			if found {
				kind = stored.Kind
			}
		}
		conversation, status, err := workflow.resolveGenerationConversationWithScopeFilter(conversationID, scopeID, kind, hasScopeFilter)
		if err != nil {
			if status == http.StatusNotFound {
				return generationTasksResponse{Tasks: []GenerationTaskRecord{}}, nil
			}
			if status == http.StatusBadRequest {
				return generationTasksResponse{}, fmt.Errorf("%w: %w", ErrInvalidGenerationTaskQuery, err)
			}
			return generationTasksResponse{}, err
		}
		kind = conversation.Kind
		conversationID = conversation.ID
		includeLegacyDefault = includeLegacyDefaultGenerationTasks(conversation.ScopeID, conversation.Kind, conversation.ID)
	} else if kind != "" {
		conversationID = DefaultGenerationConversationID(scopeID, kind)
		includeLegacyDefault = includeLegacyDefaultGenerationTasks(scopeID, kind, conversationID)
	} else {
		tasks, err := workflow.generationTasks.List(listOptions)
		if err != nil {
			return generationTasksResponse{}, err
		}
		return generationTasksResponse{Tasks: GenerationTasksForClient(tasks)}, nil
	}

	listOptions.ProjectID = projectID
	tasks, err := workflow.generationTasks.ListByConversation(kind, conversationID, includeLegacyDefault, listOptions)
	if err != nil {
		return generationTasksResponse{}, err
	}
	return generationTasksResponse{Tasks: GenerationTasksForClient(tasks)}, nil
}

// SelectedGenerationAssetQuery filters project-selected creative resources.
type SelectedGenerationAssetQuery struct {
	Kind             string
	ResourceID       string
	ResourceType     string
	SourceDocumentID string
}

// ListSelectedGenerationAssets lists project-selected assets grouped by creative resource type.
func (workflow *GenerationService) ListSelectedGenerationAssets(projectID string, query SelectedGenerationAssetQuery) (SelectedGenerationAssetsResponse, error) {
	projectID = GenerationProjectIDForRequest(projectID, "")
	if projectID == "" {
		return SelectedGenerationAssetsResponse{Assets: []SelectedGenerationAssetRecord{}}, nil
	}

	assets, err := workflow.generationTasks.ListProjectSelectedAssets(projectID)
	if err != nil {
		return SelectedGenerationAssetsResponse{}, err
	}
	return SelectedGenerationAssetsResponse{Assets: filterSelectedGenerationAssets(assets, query)}, nil
}

// ListSectionReferenceImages returns explicit additional reference images for
// one project document. The single selected/main image is returned separately
// by ListSelectedGenerationAssets.
func (workflow *GenerationService) ListSectionReferenceImages(projectID string, documentID string) (SectionReferenceImagesResponse, error) {
	projectID = GenerationProjectIDForRequest(projectID, "")
	if projectID == "" {
		return SectionReferenceImagesResponse{Assets: []SectionReferenceImageRecord{}}, nil
	}
	if workflow.generationTasks == nil {
		return SectionReferenceImagesResponse{Assets: []SectionReferenceImageRecord{}}, nil
	}
	models, err := workflow.generationTasks.repo.ListProjectSectionReferenceImages(projectID, documentID)
	if err != nil {
		return SectionReferenceImagesResponse{}, err
	}
	assets := make([]SectionReferenceImageRecord, 0, len(models))
	for _, model := range models {
		assets = append(assets, sectionReferenceImageRecordFromModel(model))
	}
	return SectionReferenceImagesResponse{Assets: assets}, nil
}

// ReplaceSectionReferenceImages replaces one section's explicit additional
// reference images. The main selected image is intentionally not touched.
func (workflow *GenerationService) ReplaceSectionReferenceImages(
	projectID string,
	documentID string,
	sectionID string,
	assetIDs []string,
) (SectionReferenceImagesResponse, int, error) {
	projectID = GenerationProjectIDForRequest(projectID, "")
	documentID = strings.TrimSpace(documentID)
	sectionID = strings.TrimSpace(sectionID)
	if projectID == "" || documentID == "" || sectionID == "" {
		return SectionReferenceImagesResponse{}, http.StatusBadRequest, fmt.Errorf("projectId, documentId and sectionId are required")
	}
	if workflow.generationTasks == nil {
		return SectionReferenceImagesResponse{}, http.StatusInternalServerError, fmt.Errorf("generation task service is not configured")
	}
	if workflow.documents != nil {
		document, err := workflow.documents.RequireWorkspaceDocument(projectID, documentID)
		if err != nil {
			return SectionReferenceImagesResponse{}, http.StatusNotFound, fmt.Errorf("document not found: %s", documentID)
		}
		if _, ok := generationDocumentSectionByBlockID(document, sectionID); !ok {
			return SectionReferenceImagesResponse{}, http.StatusNotFound, fmt.Errorf("section not found: %s", sectionID)
		}
	}

	seen := map[string]bool{}
	rows := make([]domain.ProjectSectionReferenceImageModel, 0, len(assetIDs))
	for index, rawID := range assetIDs {
		assetID := strings.TrimSpace(rawID)
		if assetID == "" || seen[assetID] {
			continue
		}
		seen[assetID] = true
		if workflow.mediaAssets == nil {
			return SectionReferenceImagesResponse{}, http.StatusInternalServerError, fmt.Errorf("media asset service is not configured")
		}
		asset, ok, err := workflow.mediaAssets.Get(assetID)
		if err != nil {
			return SectionReferenceImagesResponse{}, http.StatusInternalServerError, fmt.Errorf("loading reference asset %s: %w", assetID, err)
		}
		if !ok || !mediaAssetMatchesGenerationProject(asset.ProjectID, projectID) {
			return SectionReferenceImagesResponse{}, http.StatusNotFound, fmt.Errorf("reference asset not found: %s", assetID)
		}
		if !strings.EqualFold(strings.TrimSpace(asset.Kind), "image") {
			return SectionReferenceImagesResponse{}, http.StatusBadRequest, fmt.Errorf("reference asset must be an image: %s", assetID)
		}
		rows = append(rows, domain.ProjectSectionReferenceImageModel{
			ID:         fmt.Sprintf("section-ref:%s:%s:%s:%s", projectID, documentID, sectionID, assetID),
			ProjectID:  projectID,
			DocumentID: documentID,
			SectionID:  sectionID,
			AssetID:    assetID,
			SortOrder:  index,
		})
	}
	if err := workflow.generationTasks.repo.ReplaceProjectSectionReferenceImages(projectID, documentID, sectionID, rows); err != nil {
		return SectionReferenceImagesResponse{}, http.StatusInternalServerError, err
	}
	response, err := workflow.ListSectionReferenceImages(projectID, documentID)
	if err != nil {
		return SectionReferenceImagesResponse{}, http.StatusInternalServerError, err
	}
	return response, http.StatusOK, nil
}

func sectionReferenceImageRecordFromModel(model domain.ProjectSectionReferenceImageModel) SectionReferenceImageRecord {
	asset := model.Asset
	return SectionReferenceImageRecord{
		ID:         model.ID,
		ProjectID:  model.ProjectID,
		DocumentID: model.DocumentID,
		SectionID:  model.SectionID,
		AssetID:    model.AssetID,
		Kind:       asset.Kind,
		Title:      asset.Filename,
		URL:        asset.URL,
		PosterURL:  asset.PosterURL,
		MIMEType:   asset.MIMEType,
		SortOrder:  model.SortOrder,
		CreatedAt:  domain.StringFromTime(model.CreatedAt),
		UpdatedAt:  domain.StringFromTime(model.UpdatedAt),
	}
}

// UpdateSelectedGenerationAsset selects or unselects one project asset.
func (workflow *GenerationService) UpdateSelectedGenerationAsset(projectID string, request UpdateSelectedGenerationAssetRequest) (UpdateSelectedGenerationAssetResponse, int, error) {
	projectID = GenerationProjectIDForRequest(projectID, "")
	if projectID == "" {
		return UpdateSelectedGenerationAssetResponse{}, http.StatusBadRequest, fmt.Errorf("project id is required")
	}
	selected := true
	if request.Selected != nil {
		selected = *request.Selected
	}
	workflow.hydrateSelectedAssetRequestFromMedia(&request, projectID)
	if !selected {
		deleted, err := workflow.generationTasks.DeleteSelectedAssetByRequest(projectID, request)
		if errors.Is(err, errSelectedAssetTaskProject) || errors.Is(err, errSelectedAssetMediaProject) {
			return UpdateSelectedGenerationAssetResponse{}, http.StatusNotFound, err
		}
		if err != nil {
			return UpdateSelectedGenerationAssetResponse{}, http.StatusInternalServerError, err
		}
		return UpdateSelectedGenerationAssetResponse{Deleted: deleted}, http.StatusOK, nil
	}
	if selectedGenerationResourceType(request.ResourceType) == "" {
		return UpdateSelectedGenerationAssetResponse{}, http.StatusBadRequest, fmt.Errorf("resourceType is required")
	}
	if err := workflow.hydrateSelectedAssetRequestFromVoicePreview(&request, projectID); err != nil {
		return UpdateSelectedGenerationAssetResponse{}, http.StatusInternalServerError, err
	}
	asset, ok, err := workflow.generationTasks.UpsertSelectedAsset(projectID, request)
	if errors.Is(err, errSelectedAssetTaskProject) || errors.Is(err, errSelectedAssetMediaProject) {
		return UpdateSelectedGenerationAssetResponse{}, http.StatusNotFound, err
	}
	if err != nil {
		return UpdateSelectedGenerationAssetResponse{}, http.StatusInternalServerError, err
	}
	if !ok {
		return UpdateSelectedGenerationAssetResponse{}, http.StatusNotFound, fmt.Errorf("selected asset source was not found")
	}
	return UpdateSelectedGenerationAssetResponse{Asset: &asset}, http.StatusOK, nil
}

// DeleteSelectedGenerationAsset removes one selected project asset by ID.
func (workflow *GenerationService) DeleteSelectedGenerationAsset(projectID string, id string) (bool, error) {
	projectID = GenerationProjectIDForRequest(projectID, "")
	if projectID == "" {
		return false, fmt.Errorf("project id is required")
	}
	return workflow.generationTasks.DeleteSelectedAsset(projectID, id)
}

func (workflow *GenerationService) hydrateSelectedAssetRequestFromMedia(request *UpdateSelectedGenerationAssetRequest, projectID string) {
	if workflow == nil || workflow.mediaAssets == nil || request == nil {
		return
	}
	mediaAssetID := strings.TrimSpace(request.MediaAssetID)
	if mediaAssetID == "" {
		mediaAssetID = libraryAssetIDFromGenerationAssetURL(request.URL)
	}
	if mediaAssetID == "" {
		return
	}
	asset, ok, err := workflow.mediaAssets.Get(mediaAssetID)
	if err != nil || !ok || !mediaAssetMatchesGenerationProject(asset.ProjectID, projectID) {
		return
	}
	request.MediaAssetID = asset.ID
	if strings.TrimSpace(request.Kind) == "" {
		request.Kind = asset.Kind
	}
	if strings.TrimSpace(request.Title) == "" {
		request.Title = asset.Filename
	}
	if strings.TrimSpace(request.URL) == "" {
		request.URL = asset.URL
	}
	if strings.TrimSpace(request.MIMEType) == "" {
		request.MIMEType = asset.MIMEType
	}
	if strings.TrimSpace(request.SourceType) == "" {
		request.SourceType = "uploaded"
	}
}

func (workflow *GenerationService) hydrateSelectedAssetRequestFromVoicePreview(request *UpdateSelectedGenerationAssetRequest, projectID string) error {
	if workflow == nil || workflow.mediaAssets == nil || request == nil {
		return nil
	}
	if strings.TrimSpace(request.MediaAssetID) != "" {
		return nil
	}
	previewURL := strings.TrimSpace(request.URL)
	if !isGenerationVoicePreviewURL(previewURL) {
		return nil
	}

	filename := strings.TrimSpace(request.Title)
	if filename == "" {
		filename = strings.TrimSpace(request.ResourceTitle)
	}
	if filename == "" {
		filename = generationVoicePreviewIDFromURL(previewURL)
	}
	if filename == "" {
		filename = "内置音色预览"
	}
	asset, err := workflow.mediaAssets.SaveLinkedAssetWithOptions(
		media.MediaKindAudio,
		previewURL,
		filename,
		request.MIMEType,
		media.MediaAssetSaveOptions{
			ProjectID: projectID,
			Source:    media.MediaSourcePreview,
			Filename:  filename,
		},
	)
	if err != nil {
		return err
	}

	request.MediaAssetID = asset.ID
	if strings.TrimSpace(request.Kind) == "" {
		request.Kind = asset.Kind
	}
	if strings.TrimSpace(request.Title) == "" {
		request.Title = strings.TrimSpace(asset.Filename)
	}
	if strings.TrimSpace(request.URL) == "" {
		request.URL = asset.URL
	}
	if strings.TrimSpace(request.MIMEType) == "" {
		request.MIMEType = asset.MIMEType
	}
	if strings.TrimSpace(request.SourceType) == "" {
		request.SourceType = "imported"
	}
	return nil
}

func isGenerationVoicePreviewURL(value string) bool {
	_, _, ok := generationVoicePreviewRouteAndVoiceFromURL(value)
	return ok
}

func generationVoicePreviewRouteAndVoiceFromURL(value string) (string, string, bool) {
	parsed, err := url.Parse(strings.TrimSpace(value))
	if err != nil {
		return "", "", false
	}
	segments := strings.Split(strings.Trim(parsed.Path, "/"), "/")
	for index, segment := range segments {
		if segment != "generation" || index+3 >= len(segments) {
			continue
		}
		if segments[index+1] != "voice-previews" {
			continue
		}
		routeID, routeErr := url.PathUnescape(segments[index+2])
		if routeErr != nil {
			routeID = segments[index+2]
		}
		voiceID, voiceErr := url.PathUnescape(segments[index+3])
		if voiceErr != nil {
			voiceID = segments[index+3]
		}
		routeID = strings.TrimSpace(routeID)
		voiceID = strings.TrimSpace(voiceID)
		return routeID, voiceID, routeID != "" && voiceID != ""
	}
	return "", "", false
}

func generationVoicePreviewIDFromURL(value string) string {
	_, voiceID, _ := generationVoicePreviewRouteAndVoiceFromURL(value)
	return voiceID
}

// GetGenerationTask returns a generation task for HTTP handlers.
func (workflow *GenerationService) GetGenerationTask(id string) (generationTaskRecord, bool, error) {
	task, ok, err := workflow.generationTasks.Get(id)
	if err != nil || !ok {
		return task, ok, err
	}
	return GenerationTaskForClient(task), true, nil
}

// UpdateGenerationTaskAsset updates one generated asset for HTTP handlers.
func (workflow *GenerationService) UpdateGenerationTaskAsset(id string, assetIndex int, patch UpdateGenerationTaskAssetRequest) (generationTaskRecord, bool, error) {
	task, updated, err := workflow.generationTasks.UpdateAsset(id, assetIndex, patch)
	if err != nil || !updated {
		return task, updated, err
	}
	return GenerationTaskForClient(task), true, nil
}

// DeleteGenerationTaskAsset deletes one generated asset from a generation task.
func (workflow *GenerationService) DeleteGenerationTaskAsset(id string, assetIndex int) (generationTaskRecord, bool, error) {
	task, deleted, err := workflow.generationTasks.DeleteAsset(id, assetIndex)
	if err != nil || !deleted {
		return task, deleted, err
	}
	return GenerationTaskForClient(task), true, nil
}

// DeleteGenerationTask deletes a generation task and returns the updated task list.
func (workflow *GenerationService) DeleteGenerationTask(id string) (generationTasksResponse, bool, error) {
	deleted, err := workflow.generationTasks.Delete(id)
	if err != nil || !deleted {
		return generationTasksResponse{}, deleted, err
	}
	response, err := workflow.ListGenerationTasks(GenerationTaskListQuery{})
	return response, true, err
}

func selectedGenerationResourceType(capabilityID string) string {
	switch strings.TrimSpace(capabilityID) {
	case "character", "scene", "storyboard", "prop":
		return strings.TrimSpace(capabilityID)
	default:
		return ""
	}
}

// generationTaskResourceType returns the project resource type a task belongs
// to. The dedicated resourceType field wins; legacy tasks that encoded the
// resource type in capabilityId keep working through the fallback.
func generationTaskResourceType(task GenerationTaskRecord) string {
	if resourceType := selectedGenerationResourceType(task.ResourceType); resourceType != "" {
		return resourceType
	}
	return selectedGenerationResourceType(task.CapabilityID)
}

func filterSelectedGenerationAssets(assets []SelectedGenerationAssetRecord, query SelectedGenerationAssetQuery) []SelectedGenerationAssetRecord {
	rawResourceType := strings.TrimSpace(query.ResourceType)
	resourceType := selectedGenerationResourceType(rawResourceType)
	resourceID := strings.TrimSpace(query.ResourceID)
	sourceDocumentID := strings.TrimSpace(query.SourceDocumentID)
	kind := strings.TrimSpace(query.Kind)
	if rawResourceType != "" && resourceType == "" {
		return []SelectedGenerationAssetRecord{}
	}
	if resourceType == "" && resourceID == "" && sourceDocumentID == "" && kind == "" {
		return assets
	}

	filtered := make([]SelectedGenerationAssetRecord, 0, len(assets))
	for _, asset := range assets {
		if kind != "" && asset.Kind != kind {
			continue
		}
		if resourceType != "" && asset.ResourceType != resourceType {
			continue
		}
		if resourceID != "" && asset.ResourceID != resourceID {
			continue
		}
		if sourceDocumentID != "" && asset.SourceDocumentID != sourceDocumentID {
			continue
		}
		filtered = append(filtered, asset)
	}
	return filtered
}

// PollPendingGenerationTasks polls pending generation tasks in the background.
func (workflow *GenerationService) PollPendingGenerationTasks(ctx context.Context, limit int) {
	tasks, err := workflow.generationTasks.ListPending(limit)
	if err != nil {
		return
	}

	const maxPollConcurrency = 5
	concurrency := len(tasks)
	if concurrency > maxPollConcurrency {
		concurrency = maxPollConcurrency
	}
	if concurrency <= 1 {
		for _, task := range tasks {
			workflow.PollGenerationTask(ctx, task)
		}
		return
	}

	sem := make(chan struct{}, concurrency)
	var wg sync.WaitGroup
	for _, task := range tasks {
		if ctx.Err() != nil {
			break
		}
		wg.Add(1)
		sem <- struct{}{}
		go func(task generationTaskRecord) {
			defer wg.Done()
			defer func() { <-sem }()
			workflow.PollGenerationTask(ctx, task)
		}(task)
	}
	wg.Wait()
}

// PollGenerationTask polls one generation task and persists the result.
func (workflow *GenerationService) PollGenerationTask(ctx context.Context, task generationTaskRecord) {
	route, err := workflow.routeForStoredGenerationTask(task.ID, task, true)
	if err != nil {
		_ = workflow.generationTasks.RecordAttempt(task.ID, "poll", task.Status, "后台轮询的供应商未配置。", err)
		return
	}
	provider, err := workflow.newGenerationProvider(route)
	if err != nil {
		_ = workflow.generationTasks.RecordAttempt(task.ID, "poll", task.Status, "后台轮询的供应商未配置。", err)
		return
	}
	if strings.EqualFold(strings.TrimSpace(task.Status), "queued") && shouldQueueJimengSeedanceSubmission(route) {
		generationRequest, err := workflow.generationRequestForTask(ctx, task, route)
		if err != nil {
			_ = workflow.generationTasks.RecordAttempt(task.ID, "queue", task.Status, "后台提交视频任务失败。", err)
			return
		}
		workflow.submitQueuedJimengSeedanceGeneration(ctx, task, provider, generationRequest)
		return
	}
	if strings.EqualFold(strings.TrimSpace(task.Status), "submitting") {
		generationRequest, err := workflow.generationRequestForTask(ctx, task, route)
		if err != nil {
			_ = workflow.generationTasks.RecordAttempt(task.ID, "create", task.Status, "后台提交视频任务失败。", err)
			return
		}
		workflow.submitPendingGeneration(ctx, task, provider, generationRequest, "create", workflow.projectIDForTask(task), task.ConversationID)
		return
	}
	pollID := GenerationTaskProviderPollID(task)
	if pollID == "" {
		_ = workflow.generationTasks.RecordAttempt(task.ID, "poll", task.Status, "后台状态检查等待供应商任务 ID。", nil)
		return
	}

	pollCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()

	response, err := provider.Get(pollCtx, pollID)
	if err != nil {
		_ = workflow.generationTasks.RecordError(task.ID, err)
		if route.Kind == coregeneration.KindImage &&
			isExpiredBackgroundImageGeneration(task, time.Now().UTC()) {
			timeoutErr := backgroundImageGenerationTimeoutError()
			messageResponse := FailedGenerationResponse(task.ID, timeoutErr)
			failedTask := GenerationTaskWithMessage(task, messageResponse)
			existed, saveErr := workflow.generationTasks.UpsertExisting(failedTask)
			if saveErr != nil {
				_ = workflow.generationTasks.RecordAttempt(task.ID, "poll", task.Status, "后台状态检查超时结果保存失败。", saveErr)
				return
			}
			if !existed {
				return
			}
			workflow.syncGenerationNotificationTask(failedTask)
			_ = workflow.generationTasks.RecordAttempt(task.ID, "poll", messageResponse.Status, messageResponse.Message, timeoutErr)
			return
		}
		_ = workflow.generationTasks.RecordAttempt(task.ID, "poll", task.Status, "后台状态检查失败。", err)
		return
	}

	response = workflow.cacheGenerationResponseAssetsForTask(ctx, response, task)
	messageResponse := GenerationResponseFromCore(response, task.Kind)
	messageResponse.ID = task.ID
	// An image task recovered by background polling must not spin forever if the provider
	// never returns a result. Once the total wait since submission exceeds the cap, stop
	// polling and mark it as timed out instead.
	if route.Kind == coregeneration.KindImage &&
		IsActiveGenerationStatus(messageResponse.Status) &&
		isExpiredBackgroundImageGeneration(task, time.Now().UTC()) {
		messageResponse = FailedGenerationResponse(task.ID, backgroundImageGenerationTimeoutError())
	}
	// 视频软超时：状态改成 timeout 让界面停止转圈，但任务不判死——它仍留在
	// 轮询队列里（ListPending 收 timeout），上游晚几分钟出片也能在这里被接住，
	// 下一轮拿到 completed 会直接覆盖。只有硬超时才真正落 failed 停止查询。
	if route.Kind == coregeneration.KindVideo && IsActiveGenerationStatus(messageResponse.Status) {
		softExpired, hardExpired := backgroundVideoGenerationExpired(task, time.Now().UTC())
		switch {
		case hardExpired:
			messageResponse = FailedGenerationResponse(task.ID, backgroundVideoGenerationTimeoutError())
		case softExpired:
			messageResponse.Status = "timeout"
			messageResponse.Message = videoGenerationSoftTimeoutMessage
		}
	}
	task = GenerationTaskWithMessage(task, messageResponse)
	existed, err := workflow.generationTasks.UpsertExisting(task)
	if err != nil {
		_ = workflow.generationTasks.RecordAttempt(task.ID, "poll", messageResponse.Status, "后台状态检查结果保存失败。", err)
		return
	}
	if !existed {
		// The task was deleted while it was still being polled; do not recreate it.
		return
	}
	workflow.syncGenerationNotificationTask(task)

	_ = workflow.generationTasks.RecordAttempt(task.ID, "poll", messageResponse.Status, messageResponse.Message, nil)
}

func (workflow *GenerationService) submitPendingGeneration(
	ctx context.Context,
	task generationTaskRecord,
	provider coregeneration.Provider,
	request coregeneration.Request,
	action string,
	projectID string,
	conversationID string,
) {
	// 提交阶段也要可取消：上游受理慢的时候，用户点取消应当立刻停手。
	ctx, releaseRun := workflow.beginGenerationTaskRun(ctx, task.ID)
	defer releaseRun()

	submittingTask := task
	submittingTask.Status = "submitting"
	submittingTask.Message = "视频生成任务正在提交到模型服务，完成提交后会自动检查状态。"
	submittingTask.Error = ""
	submitExisted, err := workflow.generationTasks.UpsertExisting(submittingTask)
	if err != nil {
		slog.Error("generation task submit state could not be saved", "task_id", task.ID, "error", err)
		return
	}
	if !submitExisted {
		// The task was deleted before submission finished; do not recreate it.
		return
	}
	workflow.syncGenerationNotificationTask(submittingTask)
	_ = workflow.generationTasks.RecordAttempt(task.ID, action, submittingTask.Status, submittingTask.Message, nil)

	generationCtx, cancel := context.WithTimeout(ctx, generationRequestTimeout)
	defer cancel()

	response, err := workflow.generateWithProvider(
		generationCtx,
		provider,
		request,
		generationProviderLogContext{Action: action, TaskID: task.ID},
	)
	if err != nil {
		// 用户取消会直接掐断上游请求，这里的 err 是 context.Canceled 而不是真失败。
		// 状态已经由取消接口写成 canceled，不要再落一条 failed 把界面拉回去。
		if generationRunCanceled(ctx) {
			return
		}
		messageResponse := FailedGenerationResponse(task.ID, err)
		failedTask := GenerationTaskWithMessage(submittingTask, messageResponse)
		failedExisted, saveErr := workflow.generationTasks.UpsertExisting(failedTask)
		if saveErr != nil {
			slog.Error("generation task submission failure could not be saved", "task_id", task.ID, "error", saveErr)
			return
		}
		if !failedExisted {
			return
		}
		workflow.syncGenerationNotificationTask(failedTask)
		_ = workflow.generationTasks.RecordAttempt(task.ID, action, messageResponse.Status, messageResponse.Message, err)
		if conversation, ok, getErr := workflow.generationTasks.GetConversation(task.ConversationID); getErr == nil && ok {
			workflow.appendStudioAssistantTranscript(conversation, messageResponse)
		}
		return
	}

	providerTaskID := strings.TrimSpace(response.ID)
	assetTitle := generationAssetTitleFromRequest(request)
	response = workflow.cacheGenerationResponseAssetsWithOptions(ctx, response, generationMediaSaveOptionsWithTitle(projectID, conversationID, task.SectionID, assetTitle))
	messageResponse := generationResponseWithAssetTitle(GenerationResponseFromCore(response, task.Kind), assetTitle)
	messageResponse.ID = task.ID
	submittedTask := GenerationTaskWithMessage(submittingTask, messageResponse)
	if providerTaskID != "" {
		submittedTask.ProviderTaskID = providerTaskID
	}
	submittedExisted, err := workflow.generationTasks.UpsertExisting(submittedTask)
	if err != nil {
		slog.Error("generation task submission could not be saved", "task_id", task.ID, "error", err)
		return
	}
	if !submittedExisted {
		return
	}
	workflow.syncGenerationNotificationTask(submittedTask)
	_ = workflow.generationTasks.RecordAttempt(task.ID, action, messageResponse.Status, messageResponse.Message, nil)
	if conversation, ok, err := workflow.generationTasks.GetConversation(task.ConversationID); err == nil && ok {
		workflow.appendStudioAssistantTranscript(conversation, messageResponse)
	}
}

func (workflow *GenerationService) completeSubmittedGeneration(
	ctx context.Context,
	task generationTaskRecord,
	provider coregeneration.Provider,
	request coregeneration.Request,
	action string,
	projectID string,
	conversationID string,
) {
	// 生成阶段可取消：这是用户最常遇到「卡住」的那一步（同步出图、生视频）。
	ctx, releaseRun := workflow.beginGenerationTaskRun(ctx, task.ID)
	defer releaseRun()

	runningTask := task
	runningTask.Status = "running"
	runningTask.Message = "生成请求正在服务器上运行，可以安全刷新页面。"
	runningTask.Error = ""
	runExisted, err := workflow.generationTasks.UpsertExisting(runningTask)
	if err != nil {
		slog.Error("generation task running state could not be saved", "task_id", task.ID, "error", err)
		return
	}
	if !runExisted {
		// The task was deleted before it started running; do not recreate it.
		return
	}
	workflow.syncGenerationNotificationTask(runningTask)
	_ = workflow.generationTasks.RecordAttempt(task.ID, action, runningTask.Status, runningTask.Message, nil)

	generationCtx, cancel := context.WithTimeout(ctx, generationRequestTimeout)
	defer cancel()

	request = workflow.requestWithGenerationProgressCallback(request, runningTask, projectID, conversationID)
	response, err := workflow.generateWithProvider(
		generationCtx,
		provider,
		request,
		generationProviderLogContext{Action: action, TaskID: task.ID},
	)
	if err != nil {
		// 用户取消后上游返回的是 context.Canceled；状态已由取消接口落成
		// canceled，保留已有进度素材即可，不要再写 failed。
		if generationRunCanceled(ctx) {
			return
		}
		messageResponse := FailedGenerationResponse(task.ID, err)
		failedTask := GenerationTaskWithMessage(runningTask, messageResponse)
		failedTask = workflow.taskWithCurrentProgressAssets(task.ID, failedTask)
		failedExisted, saveErr := workflow.generationTasks.UpsertExisting(failedTask)
		if saveErr != nil {
			slog.Error("generation task failure could not be saved", "task_id", task.ID, "error", saveErr)
			return
		}
		if !failedExisted {
			return
		}
		workflow.syncGenerationNotificationTask(failedTask)
		_ = workflow.generationTasks.RecordAttempt(task.ID, action, messageResponse.Status, messageResponse.Message, err)
		if conversation, ok, getErr := workflow.generationTasks.GetConversation(task.ConversationID); getErr == nil && ok {
			workflow.appendStudioAssistantTranscript(conversation, messageResponse)
		}
		return
	}

	response = workflow.responseWithCachedProgressAssets(task.ID, response)
	// The provider ran out of its inline poll budget while still generating (e.g. jimeng
	// image still "querying"). Don't fail the task — hand it off to the background poller,
	// carrying the provider task id so it can finish once the provider returns the result.
	if len(response.Assets) == 0 && IsActiveGenerationStatus(response.Status) &&
		workflow.handOffPendingGeneration(task, runningTask, response, action) {
		return
	}
	assetTitle := generationAssetTitleFromRequest(request)
	response = workflow.cacheGenerationResponseAssetsWithOptions(ctx, response, generationMediaSaveOptionsWithTitle(projectID, conversationID, task.SectionID, assetTitle))
	messageResponse := generationResponseWithAssetTitle(GenerationResponseFromCore(response, task.Kind), assetTitle)
	messageResponse.ID = task.ID
	completedTask := GenerationTaskWithMessage(runningTask, messageResponse)
	completedExisted, err := workflow.generationTasks.UpsertExisting(completedTask)
	if err != nil {
		slog.Error("generation task completion could not be saved", "task_id", task.ID, "error", err)
		return
	}
	if !completedExisted {
		// The task was deleted before it completed; drop the result instead of recreating it.
		return
	}
	workflow.syncGenerationNotificationTask(completedTask)
	_ = workflow.generationTasks.RecordAttempt(task.ID, action, messageResponse.Status, messageResponse.Message, nil)
	if conversation, ok, err := workflow.generationTasks.GetConversation(task.ConversationID); err == nil && ok {
		workflow.appendStudioAssistantTranscript(conversation, messageResponse)
	}
}

// handOffPendingGeneration persists a still-generating background task as pending, carrying
// the provider task id so PollPendingGenerationTasks can finish it later. It reports whether
// the task was pollable (has a provider task id); if not, the caller completes it normally.
func (workflow *GenerationService) handOffPendingGeneration(
	task generationTaskRecord,
	runningTask generationTaskRecord,
	response coregeneration.Response,
	action string,
) bool {
	providerTaskID := strings.TrimSpace(response.ID)
	if providerTaskID == "" || providerTaskID == strings.TrimSpace(task.ID) ||
		!strings.Contains(providerTaskID, ":") {
		return false
	}

	messageResponse := SubmittedGenerationResponse(task.ID, coregeneration.Kind(task.Kind))
	messageResponse.ID = task.ID
	pendingTask := GenerationTaskWithMessage(runningTask, messageResponse)
	pendingTask.ProviderTaskID = providerTaskID
	pendingTask = workflow.taskWithCurrentProgressAssets(task.ID, pendingTask)
	existed, err := workflow.generationTasks.UpsertExisting(pendingTask)
	if err != nil {
		slog.Error("pending generation handoff could not be saved", "task_id", task.ID, "error", err)
		return false
	}
	if !existed {
		// The task was deleted while generating; let the caller stop without recreating it.
		return false
	}
	workflow.syncGenerationNotificationTask(pendingTask)
	_ = workflow.generationTasks.RecordAttempt(task.ID, action, pendingTask.Status, pendingTask.Message, nil)
	return true
}

func backgroundImageGenerationTimeoutError() error {
	return fmt.Errorf(
		"图片生成超时：超过 %d 分钟仍未返回结果，请重试。",
		int(maxBackgroundImageGenerationAge/time.Minute),
	)
}

// videoGenerationSoftTimeoutMessage 是软超时状态下给用户看的说明。
// 关键在最后一句：任务还在查，成片晚到会自动补上。
const videoGenerationSoftTimeoutMessage = "上游响应超时（已超过 10 分钟）：任务仍在后台继续查询，上游稍后出片会自动补上，不会重复扣费。"

func backgroundVideoGenerationTimeoutError() error {
	return fmt.Errorf(
		"视频生成超时：超过 %d 分钟仍未返回结果，已停止查询，请重试。",
		int(videoGenerationHardTimeout/time.Minute),
	)
}

func (workflow *GenerationService) requestWithGenerationProgressCallback(
	request coregeneration.Request,
	task generationTaskRecord,
	projectID string,
	conversationID string,
) coregeneration.Request {
	if request.Kind != coregeneration.KindImage || workflow.generationTasks == nil {
		return request
	}

	options := make(map[string]any, len(request.Options)+1)
	for key, value := range request.Options {
		options[key] = value
	}
	assetTitle := generationAssetTitleFromRequest(request)
	options[coregeneration.ProgressCallbackOption] = coregeneration.ProgressCallback(
		func(ctx context.Context, event coregeneration.ProgressEvent) {
			workflow.persistGenerationProgress(ctx, task, event, projectID, conversationID, assetTitle)
		},
	)
	request.Options = options

	return request
}

func (workflow *GenerationService) persistGenerationProgress(
	ctx context.Context,
	task generationTaskRecord,
	event coregeneration.ProgressEvent,
	projectID string,
	conversationID string,
	assetTitle string,
) {
	if workflow.generationTasks == nil || len(event.Response.Assets) == 0 {
		return
	}

	response := event.Response
	response.Status = "running"
	response = workflow.cacheGenerationResponseAssetsWithOptions(ctx, response, generationMediaSaveOptionsWithTitle(projectID, conversationID, task.SectionID, assetTitle))

	messageResponse := generationResponseWithAssetTitle(GenerationResponseFromCore(response, task.Kind), assetTitle)
	messageResponse.ID = task.ID
	messageResponse.Status = "running"
	messageResponse.Message = generationProgressMessage(event.Completed, event.Total)

	progressTask := GenerationTaskWithMessage(task, messageResponse)
	progressTask.Status = "running"
	existed, err := workflow.generationTasks.UpsertExisting(progressTask)
	if err != nil {
		slog.Warn("generation task progress could not be saved", "task_id", task.ID, "error", err)
		return
	}
	if !existed {
		// The task was deleted mid-generation; stop persisting progress for it.
		return
	}
	workflow.syncGenerationNotificationTask(progressTask)
}

func (workflow *GenerationService) responseWithCachedProgressAssets(
	taskID string,
	response coregeneration.Response,
) coregeneration.Response {
	if workflow.generationTasks == nil || len(response.Assets) == 0 {
		return response
	}

	task, ok, err := workflow.generationTasks.Get(taskID)
	if err != nil || !ok || len(task.Assets) != len(response.Assets) {
		return response
	}
	for _, asset := range task.Assets {
		if strings.TrimSpace(asset.URL) == "" || !isLocalMediaAssetURL(asset.URL) {
			return response
		}
	}

	for index, asset := range task.Assets {
		response.Assets[index].URL = asset.URL
		response.Assets[index].Base64 = asset.Base64
		response.Assets[index].MIMEType = asset.MIMEType
	}
	return response
}

func (workflow *GenerationService) taskWithCurrentProgressAssets(
	taskID string,
	task generationTaskRecord,
) generationTaskRecord {
	if workflow.generationTasks == nil || len(task.Assets) > 0 {
		return task
	}

	currentTask, ok, err := workflow.generationTasks.Get(taskID)
	if err != nil || !ok || len(currentTask.Assets) == 0 {
		return task
	}
	task.Assets = currentTask.Assets
	return task
}

func generationProgressMessage(completed int, total int) string {
	if total <= 0 || completed <= 0 {
		return "生成请求正在服务器上运行，可以安全刷新页面。"
	}
	if completed > total {
		completed = total
	}
	if completed == total {
		return fmt.Sprintf("已生成 %d/%d 张，正在保存结果。", completed, total)
	}

	return fmt.Sprintf("已生成 %d/%d 张，剩余继续生成中。", completed, total)
}
