package generation

import "context"

// Kind identifies the output media family.
type Kind string

const (
	// KindAudio requests generated audio.
	KindAudio Kind = "audio"
	// KindImage requests generated images.
	KindImage Kind = "image"
	// KindText requests generated text.
	KindText Kind = "text"
	// KindVideo requests generated videos.
	KindVideo Kind = "video"
)

// Asset is one generated media item.
type Asset struct {
	Kind     Kind
	URL      string
	Base64   string
	MIMEType string
	Metadata map[string]any
}

// ReferenceRole describes how an input media item should be used by a model.
type ReferenceRole string

const (
	ReferenceRoleReference  ReferenceRole = "reference"
	ReferenceRoleFirstFrame ReferenceRole = "firstFrame"
	ReferenceRoleLastFrame  ReferenceRole = "lastFrame"
)

// ReferenceMedia is a typed media input for multimodal generation.
type ReferenceMedia struct {
	Kind          Kind          `json:"kind"`
	Role          ReferenceRole `json:"role,omitempty"`
	ReferenceName string        `json:"referenceName,omitempty"`
	URL           string        `json:"url,omitempty"`
	Base64        string        `json:"base64,omitempty"`
	MIMEType      string        `json:"mimeType,omitempty"`
}

// Request describes a media generation request.
type Request struct {
	Kind          Kind
	RouteID       string
	FamilyID      string
	VersionID     string
	Provider      string
	ProjectID     string
	ProjectName   string
	ModelID       string
	Model         string
	Prompt        string
	ReferenceURLs []string
	// ReferenceMedia is additive to ReferenceURLs. Providers that only support
	// image URLs continue to use the legacy field.
	ReferenceMedia []ReferenceMedia
	OutputFormat   string
	ResponseFormat string
	Watermark      *bool
	Params         map[string]any
	ParamsResolved bool
	Options        map[string]any
}

// Response describes generated media or an accepted async task.
type Response struct {
	ID       string
	Status   string
	Model    string
	Text     string
	Assets   []Asset
	Usage    Usage
	Metadata map[string]any
}

const ProgressCallbackOption = "_mediago_progress_callback"

// ProgressEvent reports partial generation progress for providers that can surface it.
type ProgressEvent struct {
	Response  Response
	Completed int
	Total     int
}

// ProgressCallback receives partial generation results while a request is still running.
type ProgressCallback func(context.Context, ProgressEvent)

// ProgressCallbackFromOptions returns the internal progress callback when present.
func ProgressCallbackFromOptions(options map[string]any) (ProgressCallback, bool) {
	callback, ok := options[ProgressCallbackOption].(ProgressCallback)

	return callback, ok
}

// Usage captures provider token accounting.
type Usage struct {
	InputTokens     int
	OutputTokens    int
	TotalTokens     int
	ReasoningTokens int
	CachedTokens    int
}

// Provider can generate media and optionally check async task status.
type Provider interface {
	Name() string
	Generate(ctx context.Context, request Request) (Response, error)
	Get(ctx context.Context, id string) (Response, error)
}
