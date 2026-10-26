package domain

import "time"

// UpscaleJobStatus 超分任务在前端可见的生命周期。
type UpscaleJobStatus string

const (
	// UpscaleJobQueued 已提交给超分微服务，尚未开始推理。
	UpscaleJobQueued UpscaleJobStatus = "queued"
	// UpscaleJobRunning 微服务正在推理。
	UpscaleJobRunning UpscaleJobStatus = "running"
	// UpscaleJobSucceeded 推理完成且结果已登记为项目素材。
	UpscaleJobSucceeded UpscaleJobStatus = "succeeded"
	// UpscaleJobFailed 推理失败或结果入库失败。
	UpscaleJobFailed UpscaleJobStatus = "failed"
	// UpscaleJobCanceled 用户取消。
	UpscaleJobCanceled UpscaleJobStatus = "canceled"
)

// UpscaleProvider 超分服务来源；本地与云端共用同一套接口契约。
type UpscaleProvider string

const (
	// UpscaleProviderLocal 本机自托管的超分微服务。
	UpscaleProviderLocal UpscaleProvider = "local"
	// UpscaleProviderCloud 云端超分服务，接口形状与本地一致。
	UpscaleProviderCloud UpscaleProvider = "cloud"
)

// UpscaleParams 一次超分请求的可持久化参数。默认值面向 8G 显存：
// 视频走 FlashVSR FP8 + 分块，图片走 Real-ESRGAN Anime。
type UpscaleParams struct {
	// Kind 源素材种类：video 或 image。
	Kind string `json:"kind"`
	// Scale 放大倍数：2 或 4。
	Scale int `json:"scale"`
	// Dtype 推理精度：fp8 或 bf16；只有视频时序模型会用到。
	Dtype string `json:"dtype,omitempty"`
	// Model 微服务侧的模型标识；留空时由微服务按 Kind 选择默认值。
	Model string `json:"model,omitempty"`
	// LocalRange 时序模型的帧间约束窗口，仅视频有效。
	LocalRange int `json:"localRange,omitempty"`
	// Mode 视频档位：fast = 逐帧放大（快一个数量级，无时序建模），
	// quality = FlashVSR 时序超分（慢但更稳）。仅视频有效。
	Mode string `json:"mode,omitempty"`
}

// UpscaleJobModel 是一条超分任务记录，用于跨请求轮询与结果幂等入库。
type UpscaleJobModel struct {
	ID            string  `gorm:"column:id;primaryKey;size:64"`
	ProjectID     string  `gorm:"column:project_id;size:64;index"`
	SourceAssetID string  `gorm:"column:source_asset_id;size:64"`
	RemoteJobID   string  `gorm:"column:remote_job_id;size:128;index"`
	Status        string  `gorm:"column:status;size:32"`
	Progress      float64 `gorm:"column:progress"`
	Provider      string  `gorm:"column:provider;size:32"`
	ParamsJSON    string  `gorm:"column:params_json;type:text"`
	ResultAssetID string  `gorm:"column:result_asset_id;size:64"`
	Error         string  `gorm:"column:error;type:text"`
	// Width / Height 是微服务回报的输出尺寸，用于结果命名；0 表示微服务没有回报。
	Width     int       `gorm:"column:width"`
	Height    int       `gorm:"column:height"`
	CreatedAt time.Time `gorm:"column:created_at"`
	UpdatedAt time.Time `gorm:"column:updated_at"`
}

// TableName 固定表名，避免 Gorm 复数化带来的歧义。
func (UpscaleJobModel) TableName() string { return "upscale_jobs" }
