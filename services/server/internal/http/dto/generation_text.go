package dto

// TextCompletionRequest requests one non-persisted text completion.
type TextCompletionRequest struct {
	Prompt            string `json:"prompt"`
	SystemInstruction string `json:"systemInstruction,omitempty"`
	RouteID           string `json:"routeId,omitempty"`
	Model             string `json:"model,omitempty"`
	Executor          string `json:"executor,omitempty"`
	TryImageInput     bool   `json:"tryImageInput,omitempty"`
	// ReferenceURLs 让一次文本补全带上参考图，供风格反推这类「看图回答」
	// 的独立功能使用。只有底层是多模态文本路由时才能生效；传了图却拿到
	// 不支持视觉的模型时，上游会直接报错，这里不做静默降级。
	ReferenceURLs []string `json:"referenceUrls,omitempty"`
}

// TextCompletionResponse returns the model text without persisting a task.
type TextCompletionResponse struct {
	Text string `json:"text"`
}
