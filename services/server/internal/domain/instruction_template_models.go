package domain

import "time"

// InstructionTemplateModel stores a user override for an official instruction template.
//
// Content is the single source of truth for what the runtime renders:
// AppliedVersionID only records which saved version produced it, so a version
// row and the rendered content can never drift apart.
type InstructionTemplateModel struct {
	ID               string    `gorm:"column:id;primaryKey"`
	Content          string    `gorm:"column:content;not null;type:text"`
	AppliedVersionID string    `gorm:"column:applied_version_id;not null;default:''"`
	CreatedAt        time.Time `gorm:"column:created_at;not null;autoCreateTime:nano"`
	UpdatedAt        time.Time `gorm:"column:updated_at;not null;autoUpdateTime:nano"`
}

// TableName returns the backing table name.
func (InstructionTemplateModel) TableName() string {
	return "instruction_templates"
}
