package dto

import (
	"encoding/json"

	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
)

// GenerationModelsResponse returns the generation catalog.
type GenerationModelsResponse struct {
	Families      []coregeneration.ModelFamily  `json:"families"`
	Versions      []coregeneration.ModelVersion `json:"versions"`
	Routes        []coregeneration.ModelRoute   `json:"routes"`
	Models        []coregeneration.ModelSpec    `json:"models"`
	Providers     []coregeneration.ProviderInfo `json:"providers"`
	VoicePreviews []GenerationVoicePreviewAsset `json:"voicePreviews,omitempty"`
	StylePresets  []GenerationStylePreset       `json:"stylePresets,omitempty"`
}

// GenerationVoicePreviewAsset is one built-in local voice preview.
type GenerationVoicePreviewAsset struct {
	RouteID  string `json:"routeId"`
	VoiceID  string `json:"voiceId"`
	URL      string `json:"url"`
	MIMEType string `json:"mimeType"`
}

// GenerationStylePreset is one built-in visual style recommendation. The
// preset carries prompt/params templates: generation still goes through a
// normal generate request with PromptSuffix appended to the user prompt and
// Params merged into the request params.
type GenerationStylePreset struct {
	ID           string         `json:"id"`
	Title        string         `json:"title"`
	Description  string         `json:"description,omitempty"`
	Kinds        []string       `json:"kinds"`
	RouteID      string         `json:"routeId,omitempty"`
	PromptSuffix string         `json:"promptSuffix"`
	Params       map[string]any `json:"params,omitempty"`
	PreviewURL   string         `json:"previewUrl,omitempty"`
	MIMEType     string         `json:"mimeType,omitempty"`
}

// GenerationMessageRequest creates or retries a generation request.
type GenerationMessageRequest struct {
	BatchID         string                     `json:"-"`
	BatchItemID     string                     `json:"-"`
	BatchIndex      int                        `json:"-"`
	Kind            string                     `json:"kind" ts:"Kind"`
	ConversationID  string                     `json:"sessionId,omitempty"`
	ScopeID         string                     `json:"-"`
	ProjectID       string                     `json:"projectId,omitempty"`
	ProjectName     string                     `json:"-"`
	DocumentID      string                     `json:"documentId,omitempty"`
	SectionID       string                     `json:"sectionId,omitempty"`
	DocumentContext *GenerationDocumentContext `json:"documentContext,omitempty"`
	// DocumentSectionHeading is the raw heading line of the document section the
	// request resolved to, for example "## 镜01 4s｜檐雨·上弦". The segment
	// contract (段内时长、镜头时间) lives on that line, so validation reads it
	// from the document instead of requiring the caller to repeat it inside the
	// editable prompt body. Server-filled, never accepted from a client.
	DocumentSectionHeading           string                               `json:"-"`
	CapabilityID                     string                               `json:"capabilityId,omitempty"`
	ResourceType                     string                               `json:"resourceType,omitempty"`
	NotificationTarget               *GenerationNotificationTarget        `json:"notificationTarget,omitempty"`
	RouteID                          string                               `json:"routeId"`
	FamilyID                         string                               `json:"familyId,omitempty"`
	VersionID                        string                               `json:"versionId,omitempty"`
	Provider                         string                               `json:"provider,omitempty"`
	TextExecutor                     string                               `json:"textExecutor,omitempty"`
	ModelID                          string                               `json:"modelId"`
	Model                            string                               `json:"model"`
	Prompt                           string                               `json:"prompt"`
	PromptSupplements                []GenerationPromptSupplementRequest  `json:"promptSupplements,omitempty"`
	ProjectStyle                     *GenerationProjectStyleSelection     `json:"projectStyle,omitempty"`
	ProjectStyleBasePrompt           *string                              `json:"-"`
	ProjectStyleResolvedReferenceIDs []string                             `json:"-"`
	AssetTitle                       string                               `json:"assetTitle,omitempty"`
	ReferenceURLs                    []string                             `json:"referenceUrls"`
	ReferenceMedia                   []coregeneration.ReferenceMedia      `json:"referenceMedia,omitempty"`
	ReferenceAssetIDs                []string                             `json:"referenceAssetIds"`
	ReferenceBindings                []GenerationReferenceBinding         `json:"referenceBindings,omitempty"`
	Params                           map[string]any                       `json:"params"`
	PromptOptimization               *GenerationPromptOptimizationRequest `json:"promptOptimization,omitempty"`
	// PromptOptimizationMeta is filled by the server once it has identified a
	// storyboard optimization. It carries the original segment, the previous
	// shot context and the snapshot metadata through the text task; it is never
	// serialized to the client.
	PromptOptimizationMeta *GenerationPromptOptimizationMeta `json:"-"`
	SourceRefs             []ContentSourceRef                `json:"sourceRefs,omitempty"`
}

// GenerationProjectStyleSnapshot records the confirmed style used by a task.
type GenerationProjectStyleSnapshot struct {
	Version           string                                `json:"version"`
	Name              string                                `json:"name"`
	Prompt            string                                `json:"prompt"`
	ReferenceAssetIDs []string                              `json:"referenceAssetIds,omitempty"`
	ReferenceAssets   []mediamcp.ProjectStyleAssetReference `json:"referenceAssets,omitempty"`
}

// GenerationProjectStyleSelection selects a project style for one request.
type GenerationProjectStyleSelection struct {
	Mode         string                          `json:"mode"`
	Version      string                          `json:"version,omitempty"`
	Snapshot     *GenerationProjectStyleSnapshot `json:"snapshot,omitempty"`
	UseReference bool                            `json:"useReference,omitempty"`
}

// ContentSourceRef identifies formal content inserted from an installed pack.
// Community-created text has no source references.
type ContentSourceRef struct {
	PackageID string `json:"packageId"`
	ReleaseID string `json:"releaseId"`
}

// GenerationPromptSupplementRequest is one prompt-pack snapshot appended by the service.
type GenerationPromptSupplementRequest struct {
	ReferenceID     string `json:"referenceId,omitempty"`
	ReferenceName   string `json:"referenceName,omitempty"`
	ReferencePrompt string `json:"referencePrompt"`
}

// GenerationBatchRequest submits multiple normal generation requests as one tracked batch.
type GenerationBatchRequest struct {
	Concurrency       int                          `json:"concurrency,omitempty"`
	Kind              string                       `json:"kind,omitempty" ts:"Kind"`
	ConversationID    string                       `json:"sessionId,omitempty"`
	ConversationTitle string                       `json:"conversationTitle,omitempty"`
	ProjectID         string                       `json:"projectId,omitempty"`
	ScopeID           string                       `json:"scopeId,omitempty"`
	Items             []GenerationBatchItemRequest `json:"items"`
	// PromptOptimization is the batch-wide optimization configuration. It is
	// stored once on the batch header and applied per item by the runner, so a
	// batch never carries N divergent copies of the same settings.
	PromptOptimization *GenerationPromptOptimizationRequest `json:"promptOptimization,omitempty"`
}

// GenerationBatchItemRequest is one ordered child request in a generation batch.
type GenerationBatchItemRequest struct {
	ID      string                   `json:"id,omitempty"`
	Request GenerationMessageRequest `json:"request"`
	// PreflightError is set by trusted adapters (for example, run-scoped MCP
	// authorization) so one rejected item is reported without aborting siblings.
	PreflightError string `json:"-"`
}

// GenerationBatchItemResponse reports one child submission without failing its siblings.
// Async batches return every accepted item as "queued" with no taskId: the task
// only exists once the background runner has optimized and submitted that item.
type GenerationBatchItemResponse struct {
	ID              string `json:"id"`
	Index           int    `json:"index"`
	TaskID          string `json:"taskId,omitempty"`
	Status          string `json:"status"`
	Message         string `json:"message,omitempty"`
	OptimizedPrompt string `json:"optimizedPrompt,omitempty"`
	Error           string `json:"error,omitempty"`
}

// GenerationBatchResponse reports the ordered result of a batch acceptance.
// Status is queued (all items accepted), partial (some rejected up front) or
// failed (nothing accepted). It never means the images exist.
type GenerationBatchResponse struct {
	ID       string                        `json:"id"`
	Status   string                        `json:"status"`
	Total    int                           `json:"total"`
	Accepted int                           `json:"accepted"`
	Failed   int                           `json:"failed"`
	Items    []GenerationBatchItemResponse `json:"items"`
}

// GenerationBatchItemRecord is one durable child slot of an async batch,
// including the phases that precede owning a generation task.
type GenerationBatchItemRecord struct {
	ID                 string `json:"id"`
	Index              int    `json:"index"`
	Status             string `json:"status"`
	TaskID             string `json:"taskId,omitempty"`
	OptimizationTaskID string `json:"optimizationTaskId,omitempty"`
	OptimizedPrompt    string `json:"optimizedPrompt,omitempty"`
	// OptimizationError records a degraded run: the item was still generated,
	// but with the original prompt because optimization failed. It is not a
	// generation error and must not be shown as one.
	OptimizationError string `json:"optimizationError,omitempty"`
	Message           string `json:"message,omitempty"`
	Error             string `json:"error,omitempty"`
	ErrorCode         string `json:"errorCode,omitempty"`
	Retryable         bool   `json:"retryable,omitempty"`
	Attempts          int    `json:"attempts,omitempty"`
	UpdatedAt         string `json:"updatedAt,omitempty"`
}

// GenerationBatchTasksResponse returns the current persisted state of a batch's child tasks.
type GenerationBatchTasksResponse struct {
	ID         string                      `json:"id"`
	Status     string                      `json:"status"`
	Total      int                         `json:"total"`
	Queued     int                         `json:"queued"`
	Optimizing int                         `json:"optimizing"`
	Active     int                         `json:"active"`
	Completed  int                         `json:"completed"`
	Failed     int                         `json:"failed"`
	Items      []GenerationBatchItemRecord `json:"items"`
	Tasks      []GenerationTaskRecord      `json:"tasks"`
}

// GenerationReferenceBinding maps a document mention to a concrete reference.
type GenerationReferenceBinding struct {
	Kind          string `json:"kind,omitempty"`
	DocumentID    string `json:"documentId,omitempty"`
	BlockID       string `json:"blockId,omitempty"`
	AssetID       string `json:"assetId,omitempty"`
	URL           string `json:"url,omitempty"`
	ReferenceName string `json:"referenceName,omitempty"`
}

// GenerationPromptOptimizationRequest configures server-side prompt optimization before generation.
type GenerationPromptOptimizationRequest struct {
	ConversationID    string `json:"sessionId,omitempty"`
	ScopeID           string `json:"scopeId,omitempty"`
	ConversationTitle string `json:"conversationTitle,omitempty"`
	ProjectID         string `json:"projectId,omitempty"`
	CapabilityID      string `json:"capabilityId,omitempty"`
	Executor          string `json:"executor,omitempty"`
	RouteID           string `json:"routeId"`
	Model             string `json:"model,omitempty"`
	ReferenceID       string `json:"referenceId,omitempty"`
	ReferenceName     string `json:"referenceName,omitempty"`
	ReferencePrompt   string `json:"referencePrompt"`
	// 优化参考只有一条：它决定改写基线（画风、镜头语言）。版式这类不能被
	// 改写的硬约束走 PromptSupplements，由服务端在优化之后原样追加。
	Instructions string         `json:"instructions,omitempty"`
	Params       map[string]any `json:"params,omitempty"`
	// TargetKind is the media kind the optimized prompt is meant for. It decides
	// whether the server applies the video optimizer and the storyboard contract.
	TargetKind string `json:"targetKind,omitempty"`
	// ReferencePreviousShot controls whether a storyboard optimization reads the
	// previous shot. Nil means enabled, matching the UI default.
	ReferencePreviousShot *bool `json:"referencePreviousShot,omitempty"`
	// HistorySessionID identifies the originating generation session when there is no document section.
	HistorySessionID string `json:"historySessionId,omitempty"`
}

// GenerationPromptOptimizationMeta is the server-only carrier for one storyboard
// optimization: the segment as it was before the run, the section heading used
// for persistence, and the previous-shot context that was actually sent to the
// model. It is never accepted from or returned to clients.
type GenerationPromptOptimizationMeta struct {
	Storyboard        bool
	Source            string
	Original          string
	SectionHeading    string
	ProjectID         string
	DocumentID        string
	SectionID         string
	HistorySessionID  string
	TargetKind        string
	SectionTitle      string
	PreviousSectionID string
	PreviousContext   string
	ContextError      error `json:"-"`
	ReferenceID       string
	ReferenceName     string
	Model             string
	RouteID           string
	Origin            string
}

// GenerationPromptOptimizationSnapshot is one saved optimization for a section.
type GenerationPromptOptimizationSnapshot struct {
	ID                string `json:"id"`
	SectionTitle      string `json:"sectionTitle,omitempty"`
	OriginalMarkdown  string `json:"originalMarkdown"`
	SourcePrompt      string `json:"sourcePrompt,omitempty"`
	OptimizedMarkdown string `json:"optimizedMarkdown"`
	Model             string `json:"model,omitempty"`
	ReferenceName     string `json:"referenceName,omitempty"`
	CreatedAt         string `json:"createdAt"`
}

// GenerationPromptOptimizationHistoryResponse lists saved section optimizations.
type GenerationPromptOptimizationHistoryResponse struct {
	Snapshots []GenerationPromptOptimizationSnapshot `json:"snapshots"`
}

// GenerationOptimizeAndGenerateResponse returns both persisted steps of an optimized generation.
type GenerationOptimizeAndGenerateResponse struct {
	Optimization    GenerationMessageResponse `json:"optimization"`
	Generation      GenerationMessageResponse `json:"generation"`
	OptimizedPrompt string                    `json:"optimizedPrompt,omitempty"`
}

// GenerationDocumentContext identifies the source document section for generation.
type GenerationDocumentContext struct {
	ProjectID       string `json:"projectId,omitempty"`
	DocumentID      string `json:"documentId,omitempty"`
	SectionID       string `json:"sectionId,omitempty"`
	DocumentVersion *int   `json:"documentVersion,omitempty"`
}

// GenerationVoicePreviewRequest creates a short audio sample for a voice.
type GenerationVoicePreviewRequest struct {
	RouteID string         `json:"routeId"`
	VoiceID string         `json:"voiceId"`
	Params  map[string]any `json:"params,omitempty"`
}

// GenerationVoicePreviewResponse returns a playable audio asset for a voice preview.
type GenerationVoicePreviewResponse struct {
	Asset GenerationAsset `json:"asset"`
}

// ImportGenerationMediaAssetsRequest creates completed generation history
// records that reference existing media library assets.
type ImportGenerationMediaAssetsRequest struct {
	Kind              string   `json:"kind,omitempty" ts:"Kind"`
	ConversationID    string   `json:"sessionId,omitempty"`
	ScopeID           string   `json:"scopeId,omitempty"`
	ConversationTitle string   `json:"conversationTitle,omitempty"`
	ProjectID         string   `json:"projectId,omitempty"`
	DocumentID        string   `json:"documentId,omitempty"`
	SectionID         string   `json:"sectionId,omitempty"`
	CapabilityID      string   `json:"capabilityId,omitempty"`
	AssetIDs          []string `json:"assetIds"`
	AssetTitle        string   `json:"assetTitle,omitempty"`
	Prompt            string   `json:"prompt,omitempty"`
}

// ReconcileGenerationTaskRequest selects the current provider route used to pull
// an already-submitted task without submitting or charging again.
type ReconcileGenerationTaskRequest struct {
	RouteID string `json:"routeId"`
}

// GenerationMessageResponse is returned by generation create/poll/retry calls.
type GenerationMessageResponse struct {
	ID        string            `json:"id"`
	Role      string            `json:"role"`
	Status    string            `json:"status"`
	Message   string            `json:"message"`
	Text      string            `json:"text,omitempty"`
	Assets    []GenerationAsset `json:"assets"`
	Usage     GenerationUsage   `json:"usage"`
	Error     string            `json:"error,omitempty"`
	ErrorCode string            `json:"errorCode,omitempty"`
	ErrorType string            `json:"errorType,omitempty"`
	Retryable bool              `json:"retryable,omitempty"`
}

// GenerationTextStreamEvent is one server-sent event for text generation.
type GenerationTextStreamEvent struct {
	Type           string                     `json:"type"`
	TaskID         string                     `json:"taskId,omitempty"`
	ConversationID string                     `json:"sessionId,omitempty"`
	Delta          string                     `json:"delta,omitempty"`
	Message        *GenerationMessageResponse `json:"message,omitempty"`
	Status         string                     `json:"status,omitempty"`
	Error          string                     `json:"error,omitempty"`
	Usage          *GenerationUsage           `json:"usage,omitempty"`
}

// GenerationNotificationSectionTarget identifies a document section.
type GenerationNotificationSectionTarget struct {
	BlockID           string `json:"blockId"`
	DocumentID        string `json:"documentId"`
	HeadingLevel      int    `json:"headingLevel"`
	HeadingOccurrence int    `json:"headingOccurrence"`
	HeadingText       string `json:"headingText"`
	Markdown          string `json:"markdown"`
	PlainText         string `json:"plainText"`
	Prompt            string `json:"prompt"`
}

// GenerationNotificationTarget identifies where a generation notification opens.
type GenerationNotificationTarget struct {
	Kind          string                              `json:"kind"`
	ProjectID     string                              `json:"projectId,omitempty"`
	DocumentID    string                              `json:"documentId,omitempty"`
	DocumentTitle string                              `json:"documentTitle,omitempty"`
	Section       GenerationNotificationSectionTarget `json:"section"`
}

// GenerationNotificationRecord is a persisted user-facing generation notification.
type GenerationNotificationRecord struct {
	ID          string                       `json:"id"`
	TaskID      string                       `json:"taskId"`
	TaskKind    string                       `json:"taskKind" ts:"Kind"`
	TaskStatus  string                       `json:"taskStatus"`
	ProjectID   string                       `json:"projectId,omitempty"`
	Title       string                       `json:"title"`
	Description string                       `json:"description"`
	AssetCount  int                          `json:"assetCount"`
	ReadAt      string                       `json:"readAt,omitempty"`
	Target      GenerationNotificationTarget `json:"target"`
	CreatedAt   string                       `json:"createdAt"`
	UpdatedAt   string                       `json:"updatedAt"`
}

// GenerationNotificationsResponse lists generation notifications.
type GenerationNotificationsResponse struct {
	Notifications []GenerationNotificationRecord `json:"notifications"`
}

// GenerationNotificationEvent is one SSE payload for generation notifications.
type GenerationNotificationEvent struct {
	ID           string                            `json:"id"`
	Type         string                            `json:"type"`
	ProjectID    string                            `json:"projectId,omitempty"`
	Notification GenerationNotificationRecord      `json:"notification"`
	Task         *GenerationNotificationEventTask  `json:"task,omitempty"`
	Batch        *GenerationNotificationEventBatch `json:"batch,omitempty"`
	CreatedAt    string                            `json:"createdAt"`
}

// GenerationNotificationEventBatch identifies an async batch whose phase just
// changed. Clients refetch the batch detail instead of reading state from the
// event, so per-item state never travels over the stream.
type GenerationNotificationEventBatch struct {
	ID     string `json:"id"`
	Kind   string `json:"kind,omitempty"`
	Status string `json:"status"`
	Total  int    `json:"total,omitempty"`
}

// GenerationNotificationEventTask summarizes the task behind a terminal
// generation event. Clients need it to collapse one reminder per batch and to
// tell a retryable failure from a policy rejection without refetching the whole
// task list — the event itself used to carry no task identity at all.
type GenerationNotificationEventTask struct {
	ID        string `json:"id"`
	BatchID   string `json:"batchId,omitempty"`
	Kind      string `json:"kind,omitempty"`
	Status    string `json:"status"`
	Error     string `json:"error,omitempty"`
	ErrorCode string `json:"errorCode,omitempty"`
	Retryable bool   `json:"retryable,omitempty"`
}

// GenerationAsset is a generated asset reference or inline payload.
type GenerationAsset struct {
	AssetID      string `json:"assetId,omitempty"`
	Kind         string `json:"kind" ts:"Kind"`
	TaskID       string `json:"taskId,omitempty"`
	Title        string `json:"title,omitempty"`
	URL          string `json:"url,omitempty"`
	PosterURL    string `json:"posterUrl,omitempty"`
	Base64       string `json:"base64,omitempty"`
	MIMEType     string `json:"mimeType,omitempty"`
	DownloadPath string `json:"downloadPath,omitempty"`
	SlotIndex    int    `json:"slotIndex"`
	Selected     bool   `json:"selected,omitempty"`
}

// GenerationUsage contains token usage for generation providers.
type GenerationUsage struct {
	InputTokens     int `json:"inputTokens"`
	OutputTokens    int `json:"outputTokens"`
	TotalTokens     int `json:"totalTokens"`
	ReasoningTokens int `json:"reasoningTokens"`
	CachedTokens    int `json:"cachedTokens"`
}

// GenerationTaskRecord is a persisted generation task.
type GenerationTaskRecord struct {
	ID                         string                           `json:"id"`
	BatchID                    string                           `json:"batchId,omitempty"`
	BatchItemID                string                           `json:"batchItemId,omitempty"`
	BatchIndex                 int                              `json:"batchIndex,omitempty"`
	ProviderTaskID             string                           `json:"providerTaskId,omitempty"`
	ProviderConfigVersion      string                           `json:"-"`
	ProviderConfigSnapshotJSON string                           `json:"-"`
	ConversationID             string                           `json:"sessionId,omitempty"`
	ProjectID                  string                           `json:"projectId,omitempty"`
	DocumentID                 string                           `json:"documentId,omitempty"`
	SectionID                  string                           `json:"sectionId,omitempty"`
	CapabilityID               string                           `json:"capabilityId,omitempty"`
	ResourceType               string                           `json:"resourceType,omitempty"`
	Kind                       string                           `json:"kind" ts:"Kind"`
	RouteID                    string                           `json:"routeId"`
	FamilyID                   string                           `json:"familyId"`
	VersionID                  string                           `json:"versionId"`
	Provider                   string                           `json:"provider"`
	ModelID                    string                           `json:"modelId"`
	Model                      string                           `json:"model"`
	Prompt                     string                           `json:"prompt"`
	ProjectStyle               *GenerationProjectStyleSelection `json:"projectStyle,omitempty"`
	ProjectStyleBasePrompt     *string                          `json:"projectStyleBasePrompt,omitempty"`
	SourceRefs                 []ContentSourceRef               `json:"sourceRefs,omitempty"`
	AssetTitle                 string                           `json:"assetTitle,omitempty"`
	ReferenceURLs              []string                         `json:"referenceUrls"`
	ReferenceMedia             []coregeneration.ReferenceMedia  `json:"referenceMedia,omitempty"`
	ReferenceAssetIDs          []string                         `json:"referenceAssetIds"`
	Params                     map[string]any                   `json:"params"`
	Status                     string                           `json:"status"`
	Message                    string                           `json:"message"`
	Text                       string                           `json:"text,omitempty"`
	Assets                     []GenerationAsset                `json:"assets"`
	DeletedAssetSlots          []int                            `json:"deletedAssetSlots,omitempty"`
	Usage                      GenerationUsage                  `json:"usage"`
	Error                      string                           `json:"error,omitempty"`
	ErrorCode                  string                           `json:"errorCode,omitempty"`
	ErrorType                  string                           `json:"errorType,omitempty"`
	Retryable                  bool                             `json:"retryable,omitempty"`
	CreatedAt                  string                           `json:"createdAt"`
	UpdatedAt                  string                           `json:"updatedAt"`
	DurationMS                 int64                            `json:"durationMs,omitempty"`
	Attempts                   []GenerationTaskAttemptRecord    `json:"attempts,omitempty"`
	RetryCount                 int                              `json:"retryCount"`
	LastAttemptAt              string                           `json:"lastAttemptAt,omitempty"`
}

// GenerationTaskAttemptRecord is a stored task attempt.
type GenerationTaskAttemptRecord struct {
	ID        string `json:"id"`
	TaskID    string `json:"taskId"`
	Action    string `json:"action"`
	Status    string `json:"status"`
	Message   string `json:"message,omitempty"`
	Error     string `json:"error,omitempty"`
	CreatedAt string `json:"createdAt"`
}

// GenerationTasksResponse lists generation tasks.
type GenerationTasksResponse struct {
	Tasks []GenerationTaskRecord `json:"tasks"`
}

// UpdateGenerationTaskAssetRequest updates user-facing metadata on one generated asset.
type UpdateGenerationTaskAssetRequest struct {
	Selected     *bool   `json:"selected,omitempty"`
	Title        *string `json:"title,omitempty"`
	ResourceType string  `json:"resourceType,omitempty"`
}

// UpdateSelectedGenerationAssetRequest selects or unselects one project asset.
type UpdateSelectedGenerationAssetRequest struct {
	Selected         *bool  `json:"selected,omitempty"`
	ResourceType     string `json:"resourceType,omitempty"`
	ResourceID       string `json:"resourceId,omitempty"`
	ResourceTitle    string `json:"resourceTitle,omitempty"`
	MediaAssetID     string `json:"mediaAssetId,omitempty"`
	Kind             string `json:"kind,omitempty" ts:"Kind"`
	Title            string `json:"title,omitempty"`
	URL              string `json:"url,omitempty"`
	PosterURL        string `json:"posterUrl,omitempty"`
	Base64           string `json:"base64,omitempty"`
	MIMEType         string `json:"mimeType,omitempty"`
	DownloadPath     string `json:"downloadPath,omitempty"`
	SourceType       string `json:"sourceType,omitempty"`
	TaskID           string `json:"taskId,omitempty"`
	AssetIndex       *int   `json:"assetIndex,omitempty"`
	SourceTaskID     string `json:"sourceTaskId,omitempty"`
	SourceAssetIndex *int   `json:"sourceAssetIndex,omitempty"`
	SourceDocumentID string `json:"sourceDocumentId,omitempty"`
	SourceKey        string `json:"sourceKey,omitempty"`
	SortOrder        int    `json:"sortOrder,omitempty"`
}

// UpdateSelectedGenerationAssetResponse returns the selected asset mutation result.
type UpdateSelectedGenerationAssetResponse struct {
	Asset   *SelectedGenerationAssetRecord `json:"asset,omitempty"`
	Deleted bool                           `json:"deleted,omitempty"`
}

// SelectedGenerationAssetRecord is one asset selected into a project's resource overview.
type SelectedGenerationAssetRecord struct {
	ID               string `json:"id"`
	TaskID           string `json:"taskId,omitempty"`
	AssetIndex       int    `json:"assetIndex"`
	ResourceType     string `json:"resourceType"`
	ResourceID       string `json:"resourceId,omitempty"`
	ResourceTitle    string `json:"resourceTitle,omitempty"`
	MediaAssetID     string `json:"mediaAssetId,omitempty"`
	Kind             string `json:"kind" ts:"Kind"`
	Title            string `json:"title,omitempty"`
	URL              string `json:"url,omitempty"`
	PosterURL        string `json:"posterUrl,omitempty"`
	Base64           string `json:"base64,omitempty"`
	MIMEType         string `json:"mimeType,omitempty"`
	DownloadPath     string `json:"downloadPath,omitempty"`
	SourceType       string `json:"sourceType,omitempty"`
	SourceTaskID     string `json:"sourceTaskId,omitempty"`
	SourceAssetIndex int    `json:"sourceAssetIndex,omitempty"`
	SourceDocumentID string `json:"sourceDocumentId,omitempty"`
	SourceKey        string `json:"sourceKey,omitempty"`
	SortOrder        int    `json:"sortOrder,omitempty"`
	CreatedAt        string `json:"createdAt,omitempty"`
	UpdatedAt        string `json:"updatedAt,omitempty"`
}

// SelectedGenerationAssetsResponse lists project-selected creative resources.
type SelectedGenerationAssetsResponse struct {
	Assets []SelectedGenerationAssetRecord `json:"assets"`
}

// SectionReferenceImageRecord is one explicit additional reference image bound
// to a document section. The cover/main image remains in selected-assets.
type SectionReferenceImageRecord struct {
	ID         string `json:"id"`
	ProjectID  string `json:"projectId"`
	DocumentID string `json:"documentId"`
	SectionID  string `json:"sectionId"`
	AssetID    string `json:"assetId"`
	Kind       string `json:"kind"`
	Title      string `json:"title,omitempty"`
	URL        string `json:"url,omitempty"`
	PosterURL  string `json:"posterUrl,omitempty"`
	MIMEType   string `json:"mimeType,omitempty"`
	SortOrder  int    `json:"sortOrder"`
	CreatedAt  string `json:"createdAt,omitempty"`
	UpdatedAt  string `json:"updatedAt,omitempty"`
}

// SectionReferenceImagesResponse lists explicit section reference images.
type SectionReferenceImagesResponse struct {
	Assets []SectionReferenceImageRecord `json:"assets"`
}

// UpdateSectionReferenceImagesRequest replaces one section's explicit additional
// reference images in selection order.
type UpdateSectionReferenceImagesRequest struct {
	AssetIDs []string `json:"assetIds"`
}

// StoryboardVideoResourcesResponse groups project video assets by storyboard document and reel.
type StoryboardVideoResourcesResponse struct {
	ProjectID string                         `json:"projectId,omitempty"`
	Groups    []StoryboardVideoDocumentGroup `json:"groups"`
}

// StoryboardVideoDocumentGroup contains all storyboard reels for one storyboard document.
type StoryboardVideoDocumentGroup struct {
	DocumentID    string                `json:"documentId"`
	DocumentTitle string                `json:"documentTitle"`
	Reels         []StoryboardVideoReel `json:"reels"`
}

// StoryboardVideoReel is one storyboard group section with generated video assets.
type StoryboardVideoReel struct {
	ID                string `json:"id"`
	BlockID           string `json:"blockId"`
	SectionID         string `json:"sectionId"`
	Title             string `json:"title"`
	HeadingLevel      int    `json:"headingLevel"`
	HeadingOccurrence int    `json:"headingOccurrence"`
	Markdown          string `json:"markdown"`
	PlainText         string `json:"plainText,omitempty"`
	Prompt            string `json:"prompt,omitempty"`
	CanGenerate       bool   `json:"canGenerate"`
	// GeneratedVideoCount is the number of video files produced by successful generation tasks for
	// this section (historical count, independent of which video is the selected 成片).
	GeneratedVideoCount int                    `json:"generatedVideoCount"`
	Videos              []StoryboardVideoAsset `json:"videos"`
}

// StoryboardVideoAsset is one playable video associated with a storyboard reel.
type StoryboardVideoAsset struct {
	ID           string `json:"id"`
	MIMEType     string `json:"mimeType,omitempty"`
	SectionTitle string `json:"sectionTitle"`
	SourceLabel  string `json:"sourceLabel"`
	Src          string `json:"src"`
	PosterURL    string `json:"posterUrl,omitempty"`
	Title        string `json:"title"`
}

// GenerationPreferenceRecord is a persisted generation preference set.
type GenerationPreferenceRecord struct {
	SessionID     string                    `json:"sessionId"`
	ScopeID       string                    `json:"-"`
	FamilyIDs     map[string]string         `json:"familyIds" ts:"Partial<Record<Kind, string>>"`
	RouteIDs      map[string]string         `json:"routeIds"`
	VersionIDs    map[string]string         `json:"versionIds"`
	RouteParams   map[string]map[string]any `json:"routeParams"`
	StylePresetID string                    `json:"stylePresetId"`
	CreatedAt     string                    `json:"createdAt,omitempty"`
	UpdatedAt     string                    `json:"updatedAt,omitempty"`
}

// UpdateGenerationPreferenceRequest updates generation preferences for a scope.
type UpdateGenerationPreferenceRequest struct {
	ScopeID       string                    `json:"sessionId,omitempty"`
	FamilyIDs     map[string]string         `json:"familyIds" ts:"Partial<Record<Kind, string>>"`
	RouteIDs      map[string]string         `json:"routeIds"`
	VersionIDs    map[string]string         `json:"versionIds"`
	RouteParams   map[string]map[string]any `json:"routeParams"`
	StylePresetID string                    `json:"stylePresetId"`
}

// GenerationPresetRecord is a user-saved generation preset.
// Payload keeps the whole settings-form snapshot so later form fields can be
// added or removed without invalidating presets saved by older versions.
type GenerationPresetRecord struct {
	ID        string          `json:"id"`
	ProjectID string          `json:"projectId"`
	Kind      string          `json:"kind" ts:"GenerationSettingsKind"`
	Name      string          `json:"name"`
	Payload   json.RawMessage `json:"payload"`
	CreatedAt string          `json:"createdAt,omitempty"`
	UpdatedAt string          `json:"updatedAt,omitempty"`
}

// SaveGenerationPresetRequest creates or replaces a generation preset by name.
type SaveGenerationPresetRequest struct {
	ProjectID string          `json:"projectId,omitempty"`
	Kind      string          `json:"kind"`
	Name      string          `json:"name"`
	Payload   json.RawMessage `json:"payload"`
}

// GenerationConversationRecord is a persisted generation conversation.
type GenerationConversationRecord struct {
	ID           string `json:"sessionId"`
	ScopeID      string `json:"scopeId"`
	Kind         string `json:"kind" ts:"Kind"`
	Title        string `json:"title"`
	Default      bool   `json:"-"`
	TaskCount    int64  `json:"taskCount"`
	LatestPrompt string `json:"latestPrompt,omitempty"`
	CreatedAt    string `json:"createdAt"`
	UpdatedAt    string `json:"updatedAt"`
}

// GenerationConversationsResponse lists generation conversations.
type GenerationConversationsResponse struct {
	Conversations []GenerationConversationRecord `json:"sessions"`
}

// CreateGenerationConversationRequest creates a generation conversation.
type CreateGenerationConversationRequest struct {
	ID      string `json:"sessionId,omitempty"`
	ScopeID string `json:"scopeId,omitempty"`
	Kind    string `json:"kind" ts:"Kind"`
	Title   string `json:"title"`
}
