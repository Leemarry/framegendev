package dto

import "time"

// WorkflowStageRunDTO is one step of a persisted workflow run.
type WorkflowStageRunDTO struct {
	ID             string     `json:"id"`
	NodeID         string     `json:"nodeId"`
	Label          string     `json:"label"`
	Index          int        `json:"index"`
	Status         string     `json:"status"`
	Attempt        int        `json:"attempt"`
	AcceptedSlot   *int       `json:"acceptedSlot,omitempty"`
	CandidateCount int        `json:"candidateCount"`
	Error          string     `json:"error,omitempty"`
	StartedAt      *time.Time `json:"startedAt,omitempty"`
	FinishedAt     *time.Time `json:"finishedAt,omitempty"`
}

// WorkflowRunDTO is one persisted workflow run.
type WorkflowRunDTO struct {
	ID          string                `json:"id"`
	WorkflowID  string                `json:"workflowId"`
	ProjectID   string                `json:"projectId"`
	DocumentID  string                `json:"documentId"`
	SectionID   string                `json:"sectionId"`
	Status      string                `json:"status"`
	TriggerMode string                `json:"triggerMode"`
	GraphHash   string                `json:"graphHash"`
	Error       string                `json:"error,omitempty"`
	StartedAt   *time.Time            `json:"startedAt,omitempty"`
	FinishedAt  *time.Time            `json:"finishedAt,omitempty"`
	CreatedAt   time.Time             `json:"createdAt"`
	UpdatedAt   time.Time             `json:"updatedAt"`
	Stages      []WorkflowStageRunDTO `json:"stages"`
}

// CreateWorkflowRunRequest starts a run for a workflow document.
type CreateWorkflowRunRequest struct {
	WorkflowID       string `json:"workflowId"`
	DocumentID       string `json:"documentId,omitempty"`
	SectionID        string `json:"sectionId,omitempty"`
	CanvasDocumentID string `json:"canvasDocumentId,omitempty"`
	CanvasNodeID     string `json:"canvasNodeId,omitempty"`
}

// WorkflowRunResponse wraps a single run.
type WorkflowRunResponse struct {
	Run WorkflowRunDTO `json:"run"`
}

// ListWorkflowRunsResponse lists runs of one workflow.
type ListWorkflowRunsResponse struct {
	Runs []WorkflowRunDTO `json:"runs"`
}

// ConfirmWorkflowStageRequest records the candidate accepted for one stage.
type ConfirmWorkflowStageRequest struct {
	SlotIndex int `json:"slotIndex"`
}

// WorkflowRunActionResponse wraps the updated run after an action.
type WorkflowRunActionResponse struct {
	Run WorkflowRunDTO `json:"run"`
}
