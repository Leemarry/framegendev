package domain

import "time"

// GenerationPromptOptimizationModel is one saved storyboard prompt optimization
// run. It keeps the segment as it was before the optimization and the merged
// result the model actually produced, so a later shot can use both for
// continuity. The row is keyed by the optimization task ID and is never
// updated in place; every successful run appends a new snapshot.
type GenerationPromptOptimizationModel struct {
	ID                string    `gorm:"column:id;primaryKey"`
	ProjectID         string    `gorm:"column:project_id;not null;default:'';index:generation_prompt_optimizations_section_idx,priority:1"`
	DocumentID        string    `gorm:"column:document_id;not null;default:'';index:generation_prompt_optimizations_section_idx,priority:2"`
	SectionID         string    `gorm:"column:section_id;not null;default:'';index:generation_prompt_optimizations_section_idx,priority:3"`
	HistorySessionID  string    `gorm:"column:history_session_id;not null;default:'';index:generation_prompt_optimizations_session_idx,priority:1"`
	TargetKind        string    `gorm:"column:target_kind;not null;default:'';index:generation_prompt_optimizations_session_idx,priority:2"`
	SectionTitle      string    `gorm:"column:section_title;not null;default:''"`
	OriginalMarkdown  string    `gorm:"column:original_markdown;not null;default:''"`
	SourcePrompt      string    `gorm:"column:source_prompt;not null;default:''"`
	OptimizedMarkdown string    `gorm:"column:optimized_markdown;not null;default:''"`
	OptimizedAction   string    `gorm:"column:optimized_action;not null;default:''"`
	PreviousSectionID string    `gorm:"column:previous_section_id;not null;default:''"`
	Origin            string    `gorm:"column:origin;not null;default:''"`
	Model             string    `gorm:"column:model;not null;default:''"`
	RouteID           string    `gorm:"column:route_id;not null;default:''"`
	ReferenceID       string    `gorm:"column:reference_id;not null;default:''"`
	ReferenceName     string    `gorm:"column:reference_name;not null;default:''"`
	CreatedAt         time.Time `gorm:"column:created_at;not null;autoCreateTime:nano;index:generation_prompt_optimizations_section_idx,priority:4,sort:desc"`
}

// TableName returns the backing table name.
func (GenerationPromptOptimizationModel) TableName() string {
	return "generation_prompt_optimizations"
}
