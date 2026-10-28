package automation

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// HTTPExecutor drives the chain against a running MediaGo Drama server using the
// same public endpoints the workspace UI uses. It is the body of the automation
// script: an agent turn or a CLI can call it, and the chain runs without a
// browser open and without the user staying on that project.
//
// It deliberately never invents prompts, models or section ids: media settings
// come from a confirmed settings block, and section anchors come from the
// documents it writes.
type HTTPExecutor struct {
	BaseURL string
	// Settings is the confirmed media settings shared by every item in a run.
	Settings MediaSettings
	// PollInterval and PollTimeout bound how long one batch is watched. An agent
	// turn never waits; only the standalone runner uses these.
	PollInterval time.Duration
	PollTimeout  time.Duration
	Client       *http.Client
}

// MediaSettings is the confirmed route and params for one run, mirroring the
// batch dialog's persisted settings.
type MediaSettings struct {
	FamilyID  string         `json:"familyId"`
	VersionID string         `json:"versionId"`
	RouteID   string         `json:"routeId"`
	Provider  string         `json:"provider"`
	ModelID   string         `json:"modelId"`
	Model     string         `json:"model"`
	Params    map[string]any `json:"params"`
}

// NewHTTPExecutor builds an executor with sane polling bounds.
func NewHTTPExecutor(baseURL string, settings MediaSettings) *HTTPExecutor {
	return &HTTPExecutor{
		BaseURL:      strings.TrimRight(baseURL, "/"),
		PollInterval: 2 * time.Second,
		PollTimeout:  10 * time.Minute,
		Settings:     settings,
	}
}

func (executor *HTTPExecutor) client() *http.Client {
	if executor.Client != nil {
		return executor.Client
	}
	return &http.Client{Timeout: 30 * time.Second}
}

// ExtractEntities writes one catalog document per category holding the target
// entities, with explicit section anchors so the ids cannot drift later.
//
// Each document is written on its own (PATCH then POST on 404) instead of
// replacing the whole workspace: a run must never drop documents it does not own.
func (executor *HTTPExecutor) ExtractEntities(ctx context.Context, target Target) ([]Entity, error) {
	byCategory := map[string][]Entity{}
	categories := make([]string, 0, len(target.Entities))
	for _, entity := range target.Entities {
		if _, seen := byCategory[entity.Category]; !seen {
			categories = append(categories, entity.Category)
		}
		byCategory[entity.Category] = append(byCategory[entity.Category], entity)
	}

	for _, category := range categories {
		title := categoryDocumentTitle(category)
		document := workspaceDocument{
			Category: category,
			Content:  catalogMarkdown(title, byCategory[category]),
			ID:       target.Catalog[category],
			Title:    title,
		}
		if err := executor.upsertDocument(ctx, target.ProjectID, document); err != nil {
			return nil, fmt.Errorf("writing catalog document %q: %w", title, err)
		}
	}
	return target.Entities, nil
}

// GenerateImages submits one batch for the entities and returns the produced
// asset ids per section. Items without media are simply absent from the map,
// which the engine records as a failed step.
func (executor *HTTPExecutor) GenerateImages(ctx context.Context, target Target, entities []Entity) (map[string][]string, error) {
	resources, err := executor.documentResources(ctx, target.ProjectID)
	if err != nil {
		return nil, err
	}
	items := make([]batchItem, 0, len(entities))
	for _, entity := range entities {
		resource, ok := resources[resourceKey(entity.DocumentID, entity.SectionID)]
		if !ok {
			return nil, fmt.Errorf("entity %q has no parsed resource (missing anchor or empty body)", entity.Title)
		}
		item := executor.batchItem("image", target.ProjectID, resource)
		for _, id := range entity.ReferenceSectionIDs {
			var dependency Entity
			for _, candidate := range target.Entities {
				if candidate.SectionID == id {
					dependency = candidate
					break
				}
			}
			ref, exists := resources[resourceKey(dependency.DocumentID, id)]
			if !exists {
				return nil, fmt.Errorf("reference resource missing: %s", id)
			}
			item.Request["prompt"] = fmt.Sprint(item.Request["prompt"]) + fmt.Sprintf("\n身份参考：@[%s](mention://%s/%s)", ref.Title, ref.DocumentID, ref.SectionID)
		}
		items = append(items, item)
	}
	return executor.submitAndAwait(ctx, "image", target.ProjectID, items)
}

// BuildStoryboard writes the storyboard document, one H2 per shot group, each
// shot referencing the catalog entities it needs by mention link.
func (executor *HTTPExecutor) BuildStoryboard(ctx context.Context, target Target, entities []Entity) ([]Shot, error) {
	if len(target.Shots) == 0 {
		return nil, nil
	}
	mentions := make(map[string]string, len(entities))
	for _, entity := range entities {
		mentions[entity.SectionID] = fmt.Sprintf("@[%s](mention://%s/%s)", entity.Title, entity.DocumentID, entity.SectionID)
	}
	documentID := target.Shots[0].DocumentID
	title := "分镜"
	document := workspaceDocument{
		Category: "storyboard",
		Content:  storyboardMarkdown(title, target.Shots, mentions),
		ID:       documentID,
		Title:    title,
	}
	if err := executor.upsertDocument(ctx, target.ProjectID, document); err != nil {
		return nil, fmt.Errorf("writing storyboard document: %w", err)
	}
	return target.Shots, nil
}

// GenerateVideos submits one batch for the shot groups.
func (executor *HTTPExecutor) GenerateVideos(ctx context.Context, target Target, shots []Shot) (map[string][]string, error) {
	if len(shots) == 0 {
		return map[string][]string{}, nil
	}
	resources, err := executor.documentResources(ctx, target.ProjectID)
	if err != nil {
		return nil, err
	}
	items := make([]batchItem, 0, len(shots))
	for _, shot := range shots {
		resource, ok := resources[resourceKey(shot.DocumentID, shot.SectionID)]
		if !ok {
			return nil, fmt.Errorf("shot %q has no parsed storyboard resource", shot.Title)
		}
		items = append(items, executor.batchItem("video", target.ProjectID, resource))
	}
	return executor.submitAndAwait(ctx, "video", target.ProjectID, items)
}

// submitAndAwait submits one batch and maps the finished tasks back to the item
// ids the engine tracks (an item id is the section id, which is also what the
// batch tasks report).
func (executor *HTTPExecutor) submitAndAwait(ctx context.Context, kind, projectID string, items []batchItem) (map[string][]string, error) {
	produced := map[string][]string{}
	if len(items) == 0 {
		return produced, nil
	}
	var response batchResponse
	if err := executor.postJSON(ctx, "/api/v1/generation/batches", batchRequest{
		Items:     items,
		Kind:      kind,
		ProjectID: projectID,
	}, &response); err != nil {
		var status *httpStatusError
		if errors.As(err, &status) && status.Status >= 400 && status.Status < 500 {
			return produced, fmt.Errorf("submitting %s batch: %w", kind, err)
		}
		return produced, fmt.Errorf("%w: submitting %s batch: %v", ErrSubmissionUncertain, kind, err)
	}
	if strings.TrimSpace(response.ID) == "" {
		return produced, fmt.Errorf("%w: server returned no batch id", ErrSubmissionUncertain)
	}
	tasks, err := executor.awaitBatch(ctx, response.ID)
	for _, task := range tasks {
		assets := taskMediaAssets(task)
		if len(assets) > 0 {
			produced[task.SectionID] = assets
		}
	}
	if err != nil {
		return produced, fmt.Errorf("%w: batch %s: %v", ErrSubmissionUncertain, response.ID, err)
	}
	return produced, nil
}

// awaitBatch polls one batch until every task reached a terminal state.
func (executor *HTTPExecutor) awaitBatch(ctx context.Context, batchID string) ([]batchTask, error) {
	deadline := time.Now().Add(executor.PollTimeout)
	path := fmt.Sprintf("/api/v1/generation/batches/%s/tasks", url.PathEscape(batchID))
	for {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		var payload batchTasksResponse
		if err := executor.getJSON(ctx, path, &payload); err != nil {
			return nil, fmt.Errorf("polling batch: %w", err)
		}
		if isTerminalBatchStatus(payload.Status) {
			return payload.Tasks, nil
		}
		if time.Now().After(deadline) {
			return payload.Tasks, fmt.Errorf("batch %s did not finish within %s", batchID, executor.PollTimeout)
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(executor.PollInterval):
		}
	}
}

func isTerminalBatchStatus(status string) bool {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "completed", "succeeded", "success", "partial", "failed", "error", "cancelled", "canceled":
		return true
	default:
		return false
	}
}

func taskMediaAssets(task batchTask) []string {
	switch strings.ToLower(strings.TrimSpace(task.Status)) {
	case "completed", "succeeded", "success":
	default:
		return nil
	}
	ids := make([]string, 0, len(task.Assets))
	for _, asset := range task.Assets {
		if asset.URL == "" && asset.AssetID == "" {
			continue
		}
		if asset.AssetID != "" {
			ids = append(ids, asset.AssetID)
			continue
		}
		ids = append(ids, asset.URL)
	}
	return ids
}

func (executor *HTTPExecutor) batchItem(kind, projectID string, resource documentResource) batchItem {
	return batchItem{
		ID: resource.SectionID,
		Request: map[string]any{
			"assetTitle": resource.Title,
			"documentContext": map[string]string{
				"documentId": resource.DocumentID,
				"projectId":  projectID,
				"sectionId":  resource.SectionID,
			},
			"documentId":   resource.DocumentID,
			"familyId":     executor.Settings.FamilyID,
			"kind":         kind,
			"model":        executor.Settings.Model,
			"modelId":      executor.Settings.ModelID,
			"params":       executor.Settings.Params,
			"projectId":    projectID,
			"prompt":       resource.Prompt,
			"provider":     executor.Settings.Provider,
			"resourceType": resource.Type,
			"routeId":      executor.Settings.RouteID,
			"sectionId":    resource.SectionID,
			"versionId":    executor.Settings.VersionID,
		},
	}
}

func (executor *HTTPExecutor) documentResources(ctx context.Context, projectID string) (map[string]documentResource, error) {
	var payload struct {
		Resources []documentResource `json:"resources"`
	}
	path := fmt.Sprintf("/api/v1/projects/%s/workspace/resources", url.PathEscape(projectID))
	if err := executor.getJSON(ctx, path, &payload); err != nil {
		return nil, fmt.Errorf("reading document resources: %w", err)
	}
	resources := make(map[string]documentResource, len(payload.Resources))
	for _, resource := range payload.Resources {
		resources[resourceKey(resource.DocumentID, resource.SectionID)] = resource
	}
	return resources, nil
}

func workspaceDocumentsPath(projectID string) string {
	return fmt.Sprintf("/api/v1/projects/%s/workspace/documents", url.PathEscape(projectID))
}

// upsertDocument writes exactly one document, leaving every other document alone.
//
// PATCH updates in place when the document exists; a 404 falls back to POST so a
// first run on an empty project still works. This replaces the previous
// whole-workspace PUT, which silently deleted any document missing from the body.
func (executor *HTTPExecutor) upsertDocument(ctx context.Context, projectID string, document workspaceDocument) error {
	if strings.TrimSpace(document.ID) == "" {
		if err := executor.postJSON(ctx, workspaceDocumentsPath(projectID), document, nil); err != nil {
			return err
		}
		return nil
	}
	patchPath := fmt.Sprintf("%s/%s", workspaceDocumentsPath(projectID), url.PathEscape(document.ID))
	err := executor.sendJSON(ctx, http.MethodPatch, patchPath, document, nil)
	if err == nil {
		return nil
	}
	var statusError *httpStatusError
	if !errors.As(err, &statusError) || statusError.Status != http.StatusNotFound {
		return err
	}
	return executor.postJSON(ctx, workspaceDocumentsPath(projectID), document, nil)
}

func (executor *HTTPExecutor) getJSON(ctx context.Context, path string, out any) error {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, executor.BaseURL+path, nil)
	if err != nil {
		return err
	}
	return executor.do(request, out)
}

func (executor *HTTPExecutor) postJSON(ctx context.Context, path string, body any, out any) error {
	return executor.sendJSON(ctx, http.MethodPost, path, body, out)
}

func (executor *HTTPExecutor) sendJSON(ctx context.Context, method, path string, body any, out any) error {
	payload, err := json.Marshal(body)
	if err != nil {
		return err
	}
	request, err := http.NewRequestWithContext(ctx, method, executor.BaseURL+path, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/json")
	return executor.do(request, out)
}

// httpStatusError carries the response status so callers can branch on 404
// without parsing error strings.
type httpStatusError struct {
	Method string
	Path   string
	Status int
	Body   string
}

// Error keeps the original message format so existing logs stay readable.
func (err *httpStatusError) Error() string {
	return fmt.Sprintf("%s %s: HTTP %d %s", err.Method, err.Path, err.Status, strings.TrimSpace(err.Body))
}

func (executor *HTTPExecutor) do(request *http.Request, out any) error {
	response, err := executor.client().Do(request)
	if err != nil {
		return err
	}
	defer func() { _ = response.Body.Close() }()
	body, err := io.ReadAll(response.Body)
	if err != nil {
		return err
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return &httpStatusError{
			Method: request.Method,
			Path:   request.URL.Path,
			Status: response.StatusCode,
			Body:   string(body),
		}
	}
	if out == nil || len(bytes.TrimSpace(body)) == 0 {
		return nil
	}
	var envelope struct {
		Success *bool           `json:"success"`
		Data    json.RawMessage `json:"data"`
		Message string          `json:"message"`
	}
	if err := json.Unmarshal(body, &envelope); err != nil {
		return err
	}
	if envelope.Success != nil {
		if !*envelope.Success {
			return fmt.Errorf("API error: %s", envelope.Message)
		}
		return json.Unmarshal(envelope.Data, out)
	}
	return json.Unmarshal(body, out)
}

type workspaceDocument struct {
	Category string `json:"category"`
	Content  string `json:"content"`
	ID       string `json:"id"`
	Title    string `json:"title"`
}

type documentResource struct {
	ID         string `json:"id"`
	Type       string `json:"type"`
	Title      string `json:"title"`
	Prompt     string `json:"prompt"`
	DocumentID string `json:"documentId"`
	SectionID  string `json:"sectionId"`
}

type batchRequest struct {
	Items     []batchItem `json:"items"`
	Kind      string      `json:"kind"`
	ProjectID string      `json:"projectId"`
}

type batchItem struct {
	ID      string         `json:"id"`
	Request map[string]any `json:"request"`
}

type batchResponse struct {
	ID    string            `json:"id"`
	Items []batchItemResult `json:"items"`
}

type batchItemResult struct {
	ID     string `json:"id"`
	TaskID string `json:"taskId"`
}

type batchTasksResponse struct {
	ID     string      `json:"id"`
	Status string      `json:"status"`
	Tasks  []batchTask `json:"tasks"`
}

type batchTask struct {
	ID        string  `json:"id"`
	SectionID string  `json:"sectionId"`
	Status    string  `json:"status"`
	Assets    []asset `json:"assets"`
}

type asset struct {
	AssetID string `json:"assetId"`
	URL     string `json:"url"`
}

func resourceKey(documentID, sectionID string) string {
	return strings.TrimSpace(documentID) + "\x00" + strings.TrimSpace(sectionID)
}

func categoryDocumentTitle(category string) string {
	switch category {
	case "character":
		return "角色设定"
	case "scene":
		return "场景设定"
	case "prop":
		return "道具设定"
	case "storyboard":
		return "分镜"
	default:
		return category
	}
}

func catalogMarkdown(title string, entities []Entity) string {
	lines := []string{"# " + title, ""}
	for _, entity := range entities {
		lines = append(lines, "<!-- section-id: "+entity.SectionID+" -->", "## "+entity.Title, "", entity.Prompt, "")
	}
	return strings.Join(lines, "\n")
}

func storyboardMarkdown(title string, shots []Shot, mentions map[string]string) string {
	lines := []string{"# " + title, ""}
	for _, shot := range shots {
		lines = append(lines, "<!-- section-id: "+shot.SectionID+" -->", "## "+shot.Title, "", shot.Prompt, "")
		for _, sectionID := range shot.ReferenceSectionIDs {
			if mention, ok := mentions[sectionID]; ok {
				lines = append(lines, mention, "")
			}
		}
	}
	return strings.Join(lines, "\n")
}
