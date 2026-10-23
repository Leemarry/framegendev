package domain

import "time"

// GenerationPresetModel is the GORM model for user-saved generation presets.
// PayloadJSON stores the whole settings-form snapshot as JSON so that adding or
// removing form fields later never invalidates presets saved by older versions.
type GenerationPresetModel struct {
	ID          string    `gorm:"column:id;primaryKey"`
	ProjectID   string    `gorm:"column:project_id;not null;index:generation_presets_project_kind_idx,priority:1;uniqueIndex:generation_presets_project_kind_name_idx,priority:1"`
	Kind        string    `gorm:"column:kind;not null;index:generation_presets_project_kind_idx,priority:2;uniqueIndex:generation_presets_project_kind_name_idx,priority:2"`
	Name        string    `gorm:"column:name;not null;uniqueIndex:generation_presets_project_kind_name_idx,priority:3"`
	PayloadJSON string    `gorm:"column:payload_json;not null;type:text"`
	CreatedAt   time.Time `gorm:"column:created_at;not null;autoCreateTime:nano"`
	UpdatedAt   time.Time `gorm:"column:updated_at;not null;autoUpdateTime:nano"`
}

// TableName returns the backing table name.
func (GenerationPresetModel) TableName() string {
	return "generation_presets"
}
