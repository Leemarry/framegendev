package dto

// TextCompletionRequest requests one non-persisted text completion.
type TextCompletionRequest struct {
	Prompt            string `json:"prompt"`
	SystemInstruction string `json:"systemInstruction,omitempty"`
	RouteID           string `json:"routeId,omitempty"`
	Model             string `json:"model,omitempty"`
}

// TextCompletionResponse returns the model text without persisting a task.
type TextCompletionResponse struct {
	Text string `json:"text"`
}
