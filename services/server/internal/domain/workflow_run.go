package domain

import "time"

// Workflow run statuses follow the official /flow-runs contract.
const (
	WorkflowRunStatusQueued    = "queued"
	WorkflowRunStatusRunning   = "running"
	WorkflowRunStatusAwaiting  = "awaiting"
	WorkflowRunStatusCompleted = "completed"
	WorkflowRunStatusFailed    = "failed"
	WorkflowRunStatusCancelled = "cancelled"
)

// Workflow stage statuses mirror the run statuses so a client can render every
// step of a run with the same vocabulary.
const (
	WorkflowStageStatusQueued    = WorkflowRunStatusQueued
	WorkflowStageStatusRunning   = WorkflowRunStatusRunning
	WorkflowStageStatusAwaiting  = WorkflowRunStatusAwaiting
	WorkflowStageStatusCompleted = WorkflowRunStatusCompleted
	WorkflowStageStatusFailed    = WorkflowRunStatusFailed
	WorkflowStageStatusCancelled = WorkflowRunStatusCancelled
	WorkflowStageStatusSkipped   = "skipped"
)

// WorkflowRun is one durable execution of a workflow graph. The server owns the
// step order, the per-step status, and the accepted candidate; the canvas only
// confirms a slot index.
type WorkflowRun struct {
	ID          string
	WorkflowID  string
	ProjectID   string
	DocumentID  string
	SectionID   string
	Status      string
	TriggerMode string
	GraphHash   string
	Error       string
	StartedAt   *time.Time
	FinishedAt  *time.Time
	CreatedAt   time.Time
	UpdatedAt   time.Time
	Stages      []WorkflowStageRun
}

// WorkflowStageRun is one workflow node scheduled by a run.
type WorkflowStageRun struct {
	ID             string
	RunID          string
	NodeID         string
	Label          string
	Index          int
	Status         string
	Attempt        int
	AcceptedSlot   *int
	CandidateCount int
	Error          string
	StartedAt      *time.Time
	FinishedAt     *time.Time
	CreatedAt      time.Time
	UpdatedAt      time.Time
}

// WorkflowRunModel is the GORM model backing the workflow_runs table.
type WorkflowRunModel struct {
	ID          string     `gorm:"column:id;primaryKey"`
	WorkflowID  string     `gorm:"column:workflow_id;not null;index:workflow_runs_workflow_idx,priority:1"`
	ProjectID   string     `gorm:"column:project_id;not null;index:workflow_runs_project_idx"`
	DocumentID  string     `gorm:"column:document_id;not null;default:''"`
	SectionID   string     `gorm:"column:section_id;not null;default:''"`
	Status      string     `gorm:"column:status;not null;default:'queued'"`
	TriggerMode string     `gorm:"column:trigger_mode;not null;default:'manual'"`
	GraphHash   string     `gorm:"column:graph_hash;not null;default:''"`
	Error       string     `gorm:"column:error;not null;default:''"`
	StartedAt   *time.Time `gorm:"column:started_at"`
	FinishedAt  *time.Time `gorm:"column:finished_at"`
	CreatedAt   time.Time  `gorm:"column:created_at;not null;autoCreateTime:nano"`
	UpdatedAt   time.Time  `gorm:"column:updated_at;not null;autoUpdateTime:nano;index:workflow_runs_workflow_idx,priority:2,sort:desc"`

	Workflow WorkflowModel `gorm:"foreignKey:WorkflowID;references:ID;constraint:OnDelete:CASCADE"`
}

// TableName returns the backing table name.
func (WorkflowRunModel) TableName() string {
	return "workflow_runs"
}

// WorkflowStageRunModel is the GORM model backing the workflow_stage_runs table.
type WorkflowStageRunModel struct {
	ID             string     `gorm:"column:id;primaryKey"`
	RunID          string     `gorm:"column:run_id;not null;index:workflow_stage_runs_run_idx,priority:1"`
	NodeID         string     `gorm:"column:node_id;not null;index:workflow_stage_runs_node_idx"`
	Label          string     `gorm:"column:label;not null;default:''"`
	Index          int        `gorm:"column:stage_index;not null;index:workflow_stage_runs_run_idx,priority:2"`
	Status         string     `gorm:"column:status;not null;default:'queued'"`
	Attempt        int        `gorm:"column:attempt;not null;default:0"`
	AcceptedSlot   *int       `gorm:"column:accepted_slot"`
	CandidateCount int        `gorm:"column:candidate_count;not null;default:0"`
	Error          string     `gorm:"column:error;not null;default:''"`
	StartedAt      *time.Time `gorm:"column:started_at"`
	FinishedAt     *time.Time `gorm:"column:finished_at"`
	CreatedAt      time.Time  `gorm:"column:created_at;not null;autoCreateTime:nano"`
	UpdatedAt      time.Time  `gorm:"column:updated_at;not null;autoUpdateTime:nano"`

	Run WorkflowRunModel `gorm:"foreignKey:RunID;references:ID;constraint:OnDelete:CASCADE"`
}

// TableName returns the backing table name.
func (WorkflowStageRunModel) TableName() string {
	return "workflow_stage_runs"
}

// IsTerminalWorkflowRunStatus reports whether a run can no longer change.
func IsTerminalWorkflowRunStatus(status string) bool {
	switch status {
	case WorkflowRunStatusCompleted, WorkflowRunStatusFailed, WorkflowRunStatusCancelled:
		return true
	default:
		return false
	}
}
