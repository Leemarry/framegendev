package upscale

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
	servicemedia "github.com/mediago-dev/mediago-drama/services/server/internal/service/media"
)

// ErrDisabled 表示这台机器没有启用超分服务；画布据此把工具置灰。
var ErrDisabled = errors.New("超分服务未启用")

// ErrJobNotFound 表示任务不存在或不属于该项目。
var ErrJobNotFound = errors.New("超分任务不存在")

// ErrAssetNotFound 表示源素材不存在或已删除。
var ErrAssetNotFound = errors.New("项目素材不存在")

// 视频档位：fast 逐帧放大（快一个数量级，无时序建模），quality 走 FlashVSR。
const (
	upscaleModeFast    = "fast"
	upscaleModeQuality = "quality"
)

// InvalidRequestError 表示调用参数不合法；handler 据此返回 400 而不是 502。
type InvalidRequestError struct {
	Message string
}

// Error 实现 error 接口。
func (err InvalidRequestError) Error() string { return err.Message }

func invalidRequest(message string) error {
	return InvalidRequestError{Message: message}
}

// Config 是构造服务所需的运行时配置；地址来自 server.yaml，只有一处。
type Config struct {
	Enabled        bool
	BaseURL        string
	Provider       string
	VideoModel     string
	ImageModel     string
	Dtype          string
	Scale          int
	LocalRange     int
	RequestTimeout time.Duration
	JobTimeout     time.Duration
}

// MediaStore 是服务对素材库的最小依赖：读取源素材、登记结果素材。
type MediaStore interface {
	Get(id string) (servicemedia.MediaAsset, bool, error)
	ServeFilePath(asset servicemedia.MediaAsset) (string, error)
	SaveFileWithOptions(ctx context.Context, reader io.Reader, filename string, contentType string, sourceURL string, options servicemedia.MediaAssetSaveOptions) (servicemedia.MediaAsset, error)
}

// JobRepository 是服务对任务表的依赖，定义在消费方。
type JobRepository interface {
	CreateUpscaleJob(model domain.UpscaleJobModel) error
	GetUpscaleJob(projectID, id string) (domain.UpscaleJobModel, error)
	UpdateUpscaleJob(model domain.UpscaleJobModel) error
	// ListUnfinishedUpscaleJobs 供服务端推进器使用：前端不在时也要把任务跑完。
	ListUnfinishedUpscaleJobs(createdAfter time.Time, limit int) ([]domain.UpscaleJobModel, error)
}

// StartRequest 是画布发起超分时的参数；地址与模型只从服务端配置取。
type StartRequest struct {
	Scale int    `json:"scale"`
	Dtype string `json:"dtype"`
	Model string `json:"model"`
	// Mode 视频档位：fast（逐帧，默认）或 quality（FlashVSR）。
	Mode string `json:"mode"`
}

// Job 是返回给前端的任务视图。
type Job struct {
	ID       string                   `json:"id"`
	Status   string                   `json:"status"`
	Progress float64                  `json:"progress"`
	AssetID  string                   `json:"assetId,omitempty"`
	Asset    *servicemedia.MediaAsset `json:"asset,omitempty"`
	Error    string                   `json:"error,omitempty"`
}

// Health 是画布探测服务可用性的结果。
type Health struct {
	Enabled     bool   `json:"enabled"`
	Reachable   bool   `json:"reachable"`
	Provider    string `json:"provider"`
	Model       string `json:"model"`
	Dtype       string `json:"dtype"`
	Device      string `json:"device,omitempty"`
	VRAMTotalMB int    `json:"vramTotalMb,omitempty"`
	QueueDepth  int    `json:"queueDepth,omitempty"`
	Version     string `json:"version,omitempty"`
	Message     string `json:"message,omitempty"`
}

// Service 代理超分微服务并把结果登记为项目素材。
type Service struct {
	config Config
	repo   JobRepository
	media  MediaStore
	client *client
	now    func() time.Time
	newID  func() string

	mu    sync.Mutex
	locks map[string]*sync.Mutex
}

// NewService 创建超分服务；地址只在这里保存一份。
func NewService(config Config, repo JobRepository, media MediaStore, newID func() string) *Service {
	return &Service{
		config: config,
		repo:   repo,
		media:  media,
		client: newClient(config.BaseURL, config.RequestTimeout),
		now:    time.Now,
		newID:  newID,
		locks:  make(map[string]*sync.Mutex),
	}
}

// Config 返回服务当前使用的配置，供健康检查与前端展示。
func (service *Service) Config() Config {
	return service.config
}

// Health 探测超分微服务；未启用时直接返回 enabled=false，不发起网络请求。
func (service *Service) Health(ctx context.Context) Health {
	health := Health{
		Enabled:  service.config.Enabled,
		Provider: service.config.Provider,
		Dtype:    service.config.Dtype,
	}
	if !service.config.Enabled {
		health.Message = "未启用超分服务"
		return health
	}
	remote, err := service.client.health(ctx)
	if err != nil {
		health.Message = err.Error()
		return health
	}
	health.Reachable = true
	health.Model = remote.Model
	health.Dtype = remote.Dtype
	health.Device = remote.Device
	health.VRAMTotalMB = remote.VRAMTotal
	health.QueueDepth = remote.Queue
	health.Version = remote.Version
	return health
}

// Start 为一份素材提交超分任务。只接受已入库的项目素材，结果另存为新素材。
func (service *Service) Start(ctx context.Context, projectID, assetID string, request StartRequest) (Job, error) {
	if !service.config.Enabled {
		return Job{}, ErrDisabled
	}
	asset, found, err := service.media.Get(assetID)
	if err != nil {
		return Job{}, fmt.Errorf("读取源素材失败：%w", err)
	}
	if !found || asset.ProjectID != projectID || asset.TrashedAt != "" {
		return Job{}, ErrAssetNotFound
	}
	params, err := service.resolveParams(asset.Kind, request)
	if err != nil {
		return Job{}, err
	}
	source, err := service.media.ServeFilePath(asset)
	if err != nil {
		return Job{}, fmt.Errorf("定位源素材文件失败：%w", err)
	}
	file, err := openSource(source)
	if err != nil {
		return Job{}, err
	}
	defer file.Close()

	uploadCtx, cancel := context.WithTimeout(ctx, service.config.JobTimeout)
	defer cancel()
	remote, err := service.client.createJob(uploadCtx, asset.Filename, file, remoteParams{
		Kind:       params.Kind,
		Scale:      params.Scale,
		Dtype:      params.Dtype,
		Model:      params.Model,
		LocalRange: params.LocalRange,
		Mode:       params.Mode,
	})
	if err != nil {
		return Job{}, err
	}
	if remote.ID == "" {
		return Job{}, fmt.Errorf("超分服务未返回任务 ID")
	}
	payload, err := json.Marshal(params)
	if err != nil {
		return Job{}, fmt.Errorf("保存超分参数失败：%w", err)
	}
	model := domain.UpscaleJobModel{
		ID:            service.newID(),
		ProjectID:     projectID,
		SourceAssetID: asset.ID,
		RemoteJobID:   remote.ID,
		Status:        string(normalizeStatus(remote.Status)),
		Progress:      remote.Progress,
		Provider:      service.config.Provider,
		ParamsJSON:    string(payload),
		CreatedAt:     service.now(),
		UpdatedAt:     service.now(),
	}
	if err = service.repo.CreateUpscaleJob(model); err != nil {
		return Job{}, err
	}
	return Job{ID: model.ID, Status: model.Status, Progress: model.Progress}, nil
}

// Get 查询任务并按需下载结果；结果只入库一次，重复轮询返回同一份素材。
func (service *Service) Get(ctx context.Context, projectID, jobID string) (Job, error) {
	lock := service.jobLock(jobID)
	lock.Lock()
	defer lock.Unlock()

	record, err := service.repo.GetUpscaleJob(projectID, jobID)
	if err != nil {
		if repository.IsRecordNotFound(err) {
			return Job{}, ErrJobNotFound
		}
		return Job{}, err
	}
	status := domain.UpscaleJobStatus(record.Status)
	if status == domain.UpscaleJobSucceeded {
		return service.jobView(record)
	}
	if status == domain.UpscaleJobFailed || status == domain.UpscaleJobCanceled {
		return Job{ID: record.ID, Status: record.Status, Progress: record.Progress, Error: record.Error}, nil
	}
	if service.now().Sub(record.CreatedAt) > service.config.JobTimeout {
		_ = service.client.cancelJob(ctx, record.RemoteJobID)
		record, err = service.fail(record, "超分任务超时")
		if err != nil {
			return Job{}, err
		}
		return Job{ID: record.ID, Status: record.Status, Error: record.Error}, nil
	}
	remote, err := service.client.getJob(ctx, record.RemoteJobID)
	if err != nil {
		return Job{}, err
	}
	record.Progress = remote.Progress
	record.Status = string(normalizeStatus(remote.Status))
	if remote.Width > 0 {
		record.Width = remote.Width
	}
	if remote.Height > 0 {
		record.Height = remote.Height
	}
	if remote.Error != nil && remote.Error.Message != "" {
		record.Error = remote.Error.Message
	}
	switch remote.Status {
	case remoteFailed:
		record.Status = string(domain.UpscaleJobFailed)
		if record.Error == "" {
			record.Error = "超分失败"
		}
	case remoteCanceled:
		record.Status = string(domain.UpscaleJobCanceled)
	}
	if err = service.persist(record); err != nil {
		return Job{}, err
	}
	if remote.Status != remoteDone {
		return Job{ID: record.ID, Status: record.Status, Progress: record.Progress, Error: record.Error}, nil
	}
	return service.importResult(ctx, record)
}

// Cancel 取消任务；已结束的任务原样返回。
func (service *Service) Cancel(ctx context.Context, projectID, jobID string) (Job, error) {
	lock := service.jobLock(jobID)
	lock.Lock()
	defer lock.Unlock()

	record, err := service.repo.GetUpscaleJob(projectID, jobID)
	if err != nil {
		if repository.IsRecordNotFound(err) {
			return Job{}, ErrJobNotFound
		}
		return Job{}, err
	}
	status := domain.UpscaleJobStatus(record.Status)
	if status == domain.UpscaleJobSucceeded || status == domain.UpscaleJobFailed || status == domain.UpscaleJobCanceled {
		return service.jobView(record)
	}
	// 取消失败不应阻止本地状态收敛，否则用户会卡在「取消中」。
	_ = service.client.cancelJob(ctx, record.RemoteJobID)
	record.Status = string(domain.UpscaleJobCanceled)
	record.Error = ""
	if err = service.persist(record); err != nil {
		return Job{}, err
	}
	return Job{ID: record.ID, Status: record.Status}, nil
}

// ResumeUnfinished 把还在等微服务的任务往前推一轮。
//
// 任务推进原来只发生在前端轮询 Get 的时候：用户刷新或关掉页面，就没人调 Get，
// 微服务算完的图也不会被下载入库，节点永远停在「生成中」。
// 这里由服务端自己按周期推进，前端在不在都能收敛。
//
// 返回本轮推进成功的任务数；单个任务失败只记日志式的忽略，不影响其他任务。
func (service *Service) ResumeUnfinished(ctx context.Context, limit int) int {
	if service == nil || service.repo == nil {
		// 工作区数据库打开失败时服务会被构造出来但仓库为空；这里静默降级，
		// 否则后台 worker 会在空指针上崩掉整个进程。
		return 0
	}
	jobs, err := service.repo.ListUnfinishedUpscaleJobs(service.now().Add(-service.config.JobTimeout), limit)
	if err != nil {
		return 0
	}
	done := 0
	for _, job := range jobs {
		// Get 内部会做串行化、超时判定与结果入库，推进路径只此一条。
		if _, err := service.Get(ctx, job.ProjectID, job.ID); err == nil {
			done++
		}
	}
	return done
}

// resolveParams 用服务端配置补齐并校验参数，避免前端把任意模型名透传给微服务。
func (service *Service) resolveParams(kind string, request StartRequest) (domain.UpscaleParams, error) {
	kind = strings.ToLower(strings.TrimSpace(kind))
	if kind != servicemedia.MediaKindVideo && kind != servicemedia.MediaKindImage {
		return domain.UpscaleParams{}, invalidRequest("只有图片或视频可以超分")
	}
	params := domain.UpscaleParams{
		Kind:  kind,
		Scale: service.config.Scale,
		Model: service.config.ImageModel,
	}
	if kind == servicemedia.MediaKindVideo {
		params.Model = service.config.VideoModel
		params.Dtype = service.config.Dtype
		params.LocalRange = service.config.LocalRange
		// 默认走逐帧：8G 卡上 FlashVSR 实测 51.8 秒/帧，逐帧只要 3.5–9.3 秒/帧。
		// 需要更强的时序稳定性时，由用户在画布上显式选「高质量」。
		params.Mode = upscaleModeFast
	}
	if request.Scale != 0 {
		if request.Scale != 2 && request.Scale != 4 {
			return domain.UpscaleParams{}, invalidRequest("放大倍数只支持 2 或 4")
		}
		params.Scale = request.Scale
	}
	if kind == servicemedia.MediaKindVideo && strings.TrimSpace(request.Dtype) != "" {
		dtype := strings.ToLower(strings.TrimSpace(request.Dtype))
		if dtype != "fp8" && dtype != "bf16" {
			return domain.UpscaleParams{}, invalidRequest("精度只支持 fp8 或 bf16")
		}
		params.Dtype = dtype
	}
	if kind == servicemedia.MediaKindVideo && strings.TrimSpace(request.Mode) != "" {
		mode := strings.ToLower(strings.TrimSpace(request.Mode))
		if mode != upscaleModeFast && mode != upscaleModeQuality {
			return domain.UpscaleParams{}, invalidRequest("视频档位只支持 fast 或 quality")
		}
		params.Mode = mode
	}
	return params, nil
}

// importResult 下载结果并登记为新素材；`result_asset_id` 已存在时直接复用。
func (service *Service) importResult(ctx context.Context, record domain.UpscaleJobModel) (Job, error) {
	if record.ResultAssetID != "" {
		return service.jobView(record)
	}
	params := domain.UpscaleParams{}
	_ = json.Unmarshal([]byte(record.ParamsJSON), &params)
	body, contentType, err := service.client.download(ctx, record.RemoteJobID)
	if err != nil {
		return Job{}, err
	}
	defer body.Close()
	name := resultFilename(service.sourceFilename(record.SourceAssetID), record.SourceAssetID, params, record.Width, record.Height)
	options := servicemedia.MediaAssetSaveOptions{
		ProjectID: record.ProjectID,
		Source:    servicemedia.MediaSourceToolbox,
	}
	asset, err := service.media.SaveFileWithOptions(ctx, body, name, contentType, "", options)
	if err != nil {
		return Job{}, fmt.Errorf("保存超分结果失败：%w", err)
	}
	record.Status = string(domain.UpscaleJobSucceeded)
	record.Progress = 1
	record.ResultAssetID = asset.ID
	record.Error = ""
	if err = service.persist(record); err != nil {
		return Job{}, err
	}
	return Job{ID: record.ID, Status: record.Status, Progress: 1, AssetID: asset.ID, Asset: &asset}, nil
}

// sourceFilename 读取源素材文件名；读不到时退回素材 ID，保证命名仍可辨认。
func (service *Service) sourceFilename(assetID string) string {
	asset, found, err := service.media.Get(assetID)
	if err != nil || !found {
		return assetID
	}
	return asset.Filename
}

// jobView 把记录转成前端视图；成功时带上已入库的素材。
func (service *Service) jobView(record domain.UpscaleJobModel) (Job, error) {
	view := Job{ID: record.ID, Status: record.Status, Progress: record.Progress, Error: record.Error}
	if record.ResultAssetID == "" {
		return view, nil
	}
	asset, found, err := service.media.Get(record.ResultAssetID)
	if err != nil {
		return Job{}, err
	}
	if found {
		view.AssetID = asset.ID
		view.Asset = &asset
	}
	return view, nil
}

// fail 把任务收敛为失败并返回更新后的记录，避免调用方拿着旧副本读取错误信息。
func (service *Service) fail(record domain.UpscaleJobModel, message string) (domain.UpscaleJobModel, error) {
	record.Status = string(domain.UpscaleJobFailed)
	record.Error = message
	return record, service.persist(record)
}

func (service *Service) persist(record domain.UpscaleJobModel) error {
	record.UpdatedAt = service.now()
	return service.repo.UpdateUpscaleJob(record)
}

func (service *Service) jobLock(id string) *sync.Mutex {
	service.mu.Lock()
	defer service.mu.Unlock()
	lock, ok := service.locks[id]
	if !ok {
		lock = &sync.Mutex{}
		service.locks[id] = lock
	}
	return lock
}

// resultFilename 按「原名 + 倍数 + 分辨率 + 扩展名」命名，避免覆盖源素材。
// 微服务没回报尺寸时退回「原名 + 倍数」，不写猜测出来的分辨率。
func resultFilename(sourceName string, sourceID string, params domain.UpscaleParams, width, height int) string {
	ext := ".mp4"
	if params.Kind == servicemedia.MediaKindImage {
		ext = ".png"
	}
	base := strings.TrimSuffix(filepath.Base(strings.TrimSpace(sourceName)), filepath.Ext(sourceName))
	if base == "" || base == "." {
		base = sourceID
	}
	if width > 0 && height > 0 {
		return fmt.Sprintf("%s-upscale-%dx-%dx%d%s", base, params.Scale, width, height, ext)
	}
	return fmt.Sprintf("%s-upscale-%dx%s", base, params.Scale, ext)
}

// openSource 打开源文件；单独抽出便于测试替换。
func openSource(path string) (io.ReadCloser, error) {
	return os.Open(path)
}

func normalizeStatus(status remoteStatus) domain.UpscaleJobStatus {
	switch status {
	case remoteRunning:
		return domain.UpscaleJobRunning
	case remoteDone:
		return domain.UpscaleJobSucceeded
	case remoteFailed:
		return domain.UpscaleJobFailed
	case remoteCanceled:
		return domain.UpscaleJobCanceled
	default:
		return domain.UpscaleJobQueued
	}
}
