package domain

import "time"

// InstructionTemplateVersionModel is one user-saved snapshot of an instruction
// template. Versions are append-only history: applying a version copies its
// content into the instruction_templates row that the runtime reads.
type InstructionTemplateVersionModel struct {
	ID         string    `gorm:"column:id;primaryKey"`
	TemplateID string    `gorm:"column:template_id;not null;index:idx_instruction_template_versions_template"`
	Label      string    `gorm:"column:label;not null;default:''"`
	Content    string    `gorm:"column:content;not null;type:text"`
	CreatedAt  time.Time `gorm:"column:created_at;not null;autoCreateTime:nano"`
}

// TableName returns the backing table name.
func (InstructionTemplateVersionModel) TableName() string {
	return "instruction_template_versions"
}
