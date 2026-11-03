package upscale

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
	servicemedia "github.com/mediago-dev/mediago-drama/services/server/internal/service/media"
)

type fakeRepo struct {
	mu   sync.Mutex
	jobs map[string]domain.UpscaleJobModel
}

func newFakeRepo() *fakeRepo { return &fakeRepo{jobs: map[string]domain.UpscaleJobModel{}} }

func (repo *fakeRepo) CreateUpscaleJob(model domain.UpscaleJobModel) error {
	repo.mu.Lock()
	defer repo.mu.Unlock()
	repo.jobs[model.ID] = model
	return nil
}

func (repo *fakeRepo) GetUpscaleJob(projectID, id string) (domain.UpscaleJobModel, error) {
	repo.mu.Lock()
	defer repo.mu.Unlock()
	model, ok := repo.jobs[id]
	if !ok || model.ProjectID != projectID {
		return domain.UpscaleJobModel{}, repository.ErrRecordNotFound
	}
	return model, nil
}

func (repo *fakeRepo) UpdateUpscaleJob(model domain.UpscaleJobModel) error {
	repo.mu.Lock()
	defer repo.mu.Unlock()
	if _, ok := repo.jobs[model.ID]; !ok {
		return repository.ErrRecordNotFound
	}
	repo.jobs[model.ID] = model
	return nil
}

// ListUnfinishedUpscaleJobs 供服务端推进器使用；语义要和 SQL 版一致：
// 只返回还在等进行中的任务，按创建时间正序。
func (repo *fakeRepo) ListUnfinishedUpscaleJobs(createdAfter time.Time, limit int) ([]domain.UpscaleJobModel, error) {
	repo.mu.Lock()
	defer repo.mu.Unlock()
	models := make([]domain.UpscaleJobModel, 0, len(repo.jobs))
	for _, model := range repo.jobs {
		if model.CreatedAt.Before(createdAfter) {
			continue
		}
		status := domain.UpscaleJobStatus(model.Status)
		if status != domain.UpscaleJobQueued && status != domain.UpscaleJobRunning {
			continue
		}
		models = append(models, model)
	}
	if limit > 0 && len(models) > limit {
		models = models[:limit]
	}
	return models, nil
}

type fakeMedia struct {
	assets  map[string]servicemedia.MediaAsset
	inputs  map[string]string
	saved   []string
	content []byte
}

func newFakeMedia() *fakeMedia {
	return &fakeMedia{assets: map[string]servicemedia.MediaAsset{}, inputs: map[string]string{}}
}

func (media *fakeMedia) Get(id string) (servicemedia.MediaAsset, bool, error) {
	asset, ok := media.assets[id]
	return asset, ok, nil
}

func (media *fakeMedia) ServeFilePath(asset servicemedia.MediaAsset) (string, error) {
	return media.inputs[asset.ID], nil
}

func (media *fakeMedia) SaveFileWithOptions(_ context.Context, reader io.Reader, filename string, contentType string, _ string, options servicemedia.MediaAssetSaveOptions) (servicemedia.MediaAsset, error) {
	data, _ := io.ReadAll(reader)
	media.content = data
	media.saved = append(media.saved, filename)
	asset := servicemedia.MediaAsset{
		ID:        "asset-result",
		Kind:      servicemedia.MediaKindVideo,
		Filename:  filename,
		ProjectID: options.ProjectID,
		Source:    options.Source,
	}
	media.assets[asset.ID] = asset
	return asset, nil
}

// newTestService builds a Service pointed at a stub upscale microservice.
func newTestService(t *testing.T, handler http.HandlerFunc) (*Service, *fakeRepo, *fakeMedia) {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	repo := newFakeRepo()
	media := newFakeMedia()
	service := NewService(Config{
		Enabled:        true,
		BaseURL:        server.URL,
		Provider:       "local",
		VideoModel:     "flashvsr",
		ImageModel:     "realesrgan-anime",
		Dtype:          "fp8",
		Scale:          2,
		LocalRange:     11,
		RequestTimeout: 5 * time.Second,
		JobTimeout:     time.Minute,
	}, repo, media, func() string { return "job-1" })
	return service, repo, media
}

func videoAsset() servicemedia.MediaAsset {
	return servicemedia.MediaAsset{ID: "asset-src", Kind: servicemedia.MediaKindVideo, Filename: "clip.mp4", ProjectID: "p1"}
}

func imageAsset() servicemedia.MediaAsset {
	return servicemedia.MediaAsset{ID: "asset-src", Kind: servicemedia.MediaKindImage, Filename: "board.png", ProjectID: "p1"}
}

func TestStartStoresResolvedParams(t *testing.T) {
	service, repo, media := newTestService(t, func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/v1/jobs" {
			t.Errorf("path = %s", request.URL.Path)
		}
		if err := request.ParseMultipartForm(8 << 20); err != nil {
			t.Errorf("parse multipart: %v", err)
		}
		if got := request.FormValue("model"); got != "flashvsr" {
			t.Errorf("model = %q, want config model", got)
		}
		if got := request.FormValue("scale"); got != "4" {
			t.Errorf("scale = %q", got)
		}
		// 视频默认档必须真的发给微服务，否则档位选择等于没生效。
		if got := request.FormValue("mode"); got != "fast" {
			t.Errorf("mode = %q, want fast", got)
		}
		_ = json.NewEncoder(writer).Encode(remoteJob{ID: "remote-1", Status: remoteQueued})
	})
	media.assets["asset-src"] = videoAsset()
	media.inputs["asset-src"] = writeTempFile(t, "clip")

	job, err := service.Start(context.Background(), "p1", "asset-src", StartRequest{Scale: 4, Dtype: "bf16"})
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	if job.ID != "job-1" || job.Status != "queued" {
		t.Fatalf("job = %+v", job)
	}
	record, err := repo.GetUpscaleJob("p1", "job-1")
	if err != nil {
		t.Fatalf("GetUpscaleJob: %v", err)
	}
	var params domain.UpscaleParams
	if err := json.Unmarshal([]byte(record.ParamsJSON), &params); err != nil {
		t.Fatalf("params: %v", err)
	}
	if params.Scale != 4 || params.Dtype != "bf16" || params.Model != "flashvsr" || params.LocalRange != 11 {
		t.Fatalf("params = %+v", params)
	}
	if params.Mode != upscaleModeFast {
		t.Fatalf("params.Mode = %q, want fast", params.Mode)
	}
}

func TestStartRejectsBorrowedAsset(t *testing.T) {
	service, _, media := newTestService(t, func(writer http.ResponseWriter, _ *http.Request) {
		t.Error("should not reach the microservice")
	})
	asset := videoAsset()
	asset.ProjectID = "other"
	media.assets[asset.ID] = asset

	_, err := service.Start(context.Background(), "p1", "asset-src", StartRequest{})
	if err == nil || !strings.Contains(err.Error(), "素材不存在") {
		t.Fatalf("err = %v", err)
	}
}

func TestGetImportsResultOnce(t *testing.T) {
	var downloads int
	service, _, media := newTestService(t, func(writer http.ResponseWriter, request *http.Request) {
		switch {
		case request.URL.Path == "/v1/jobs":
			_ = json.NewEncoder(writer).Encode(remoteJob{ID: "remote-1", Status: remoteRunning})
		case strings.HasSuffix(request.URL.Path, "/result"):
			downloads++
			writer.Header().Set("Content-Type", "video/mp4")
			_, _ = writer.Write([]byte("upscaled-bytes"))
		default:
			_ = json.NewEncoder(writer).Encode(remoteJob{ID: "remote-1", Status: remoteDone, Progress: 1, Width: 2560, Height: 1440})
		}
	})
	media.assets["asset-src"] = videoAsset()
	media.inputs["asset-src"] = writeTempFile(t, "clip")

	if _, err := service.Start(context.Background(), "p1", "asset-src", StartRequest{}); err != nil {
		t.Fatalf("Start: %v", err)
	}
	job, err := service.Get(context.Background(), "p1", "job-1")
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if job.Status != "succeeded" || job.AssetID != "asset-result" {
		t.Fatalf("job = %+v", job)
	}
	if downloads != 1 || len(media.saved) != 1 {
		t.Fatalf("downloads = %d, saved = %v", downloads, media.saved)
	}
	if media.saved[0] != "clip-upscale-2x-2560x1440.mp4" {
		t.Fatalf("saved name = %q", media.saved[0])
	}
	again, err := service.Get(context.Background(), "p1", "job-1")
	if err != nil {
		t.Fatalf("second Get: %v", err)
	}
	if again.AssetID != "asset-result" || downloads != 1 {
		t.Fatalf("result imported twice: downloads=%d job=%+v", downloads, again)
	}
}

func TestResumeUnfinishedImportsWithoutClientPolling(t *testing.T) {
	// 用户点了超分就切走页面：前端不再轮询 Get，任务也得自己跑到终态并入库，
	// 否则画布节点永远停在「生成中」，微服务算完的图也没人下载。
	var downloads int
	service, repo, media := newTestService(t, func(writer http.ResponseWriter, request *http.Request) {
		switch {
		case request.URL.Path == "/v1/jobs":
			_ = json.NewEncoder(writer).Encode(remoteJob{ID: "remote-1", Status: remoteQueued})
		case strings.HasSuffix(request.URL.Path, "/result"):
			downloads++
			writer.Header().Set("Content-Type", "image/png")
			_, _ = writer.Write([]byte("upscaled-bytes"))
		default:
			_ = json.NewEncoder(writer).Encode(remoteJob{ID: "remote-1", Status: remoteDone, Progress: 1, Width: 6144, Height: 4096})
		}
	})
	media.assets["asset-src"] = imageAsset()
	media.inputs["asset-src"] = writeTempFile(t, "board")

	if _, err := service.Start(context.Background(), "p1", "asset-src", StartRequest{Scale: 4}); err != nil {
		t.Fatalf("Start: %v", err)
	}
	if done := service.ResumeUnfinished(context.Background(), 5); done != 1 {
		t.Fatalf("ResumeUnfinished advanced %d jobs, want 1", done)
	}
	record, err := repo.GetUpscaleJob("p1", "job-1")
	if err != nil {
		t.Fatalf("GetUpscaleJob: %v", err)
	}
	if record.Status != string(domain.UpscaleJobSucceeded) || record.ResultAssetID != "asset-result" {
		t.Fatalf("record = %+v", record)
	}
	if record.Width != 6144 || record.Height != 4096 {
		t.Fatalf("size = %dx%d", record.Width, record.Height)
	}
	if downloads != 1 {
		t.Fatalf("downloads = %d, want 1", downloads)
	}
	// 已经终态的任务不该被反复推进（否则会重复下载入库）。
	if done := service.ResumeUnfinished(context.Background(), 5); done != 0 {
		t.Fatalf("ResumeUnfinished re-ran settled job: %d", done)
	}
}

func TestGetSurfacesRemoteFailure(t *testing.T) {
	service, _, media := newTestService(t, func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path == "/v1/jobs" {
			_ = json.NewEncoder(writer).Encode(remoteJob{ID: "remote-1", Status: remoteQueued})
			return
		}
		_ = json.NewEncoder(writer).Encode(remoteJob{
			ID:     "remote-1",
			Status: remoteFailed,
			Error:  &remoteError{Code: "OOM", Message: "显存不足"},
		})
	})
	media.assets["asset-src"] = videoAsset()
	media.inputs["asset-src"] = writeTempFile(t, "clip")

	if _, err := service.Start(context.Background(), "p1", "asset-src", StartRequest{}); err != nil {
		t.Fatalf("Start: %v", err)
	}
	job, err := service.Get(context.Background(), "p1", "job-1")
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if job.Status != "failed" || job.Error != "显存不足" {
		t.Fatalf("job = %+v", job)
	}
}

func TestGetTimesOutStaleJob(t *testing.T) {
	var canceled int
	service, repo, media := newTestService(t, func(writer http.ResponseWriter, request *http.Request) {
		switch request.Method {
		case http.MethodPost:
			_ = json.NewEncoder(writer).Encode(remoteJob{ID: "remote-1", Status: remoteQueued})
		case http.MethodDelete:
			canceled++
			writer.WriteHeader(http.StatusNoContent)
		}
	})
	media.assets["asset-src"] = videoAsset()
	media.inputs["asset-src"] = writeTempFile(t, "clip")

	if _, err := service.Start(context.Background(), "p1", "asset-src", StartRequest{}); err != nil {
		t.Fatalf("Start: %v", err)
	}
	record, err := repo.GetUpscaleJob("p1", "job-1")
	if err != nil {
		t.Fatalf("GetUpscaleJob: %v", err)
	}
	// 模拟任务卡在排队：超过 job_timeout 后必须主动取消并标记失败。
	record.CreatedAt = time.Now().Add(-2 * time.Minute)
	if err := repo.UpdateUpscaleJob(record); err != nil {
		t.Fatalf("UpdateUpscaleJob: %v", err)
	}

	job, err := service.Get(context.Background(), "p1", "job-1")
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if job.Status != "failed" || !strings.Contains(job.Error, "超时") || canceled != 1 {
		t.Fatalf("job = %+v, canceled = %d", job, canceled)
	}
}

func TestGetUnknownJob(t *testing.T) {
	service, _, _ := newTestService(t, func(http.ResponseWriter, *http.Request) {})
	if _, err := service.Get(context.Background(), "p1", "missing"); !errors.Is(err, ErrJobNotFound) {
		t.Fatalf("err = %v", err)
	}
}

func TestCancelMarksJobCanceled(t *testing.T) {
	var canceled int
	service, repo, media := newTestService(t, func(writer http.ResponseWriter, request *http.Request) {
		switch request.Method {
		case http.MethodPost:
			_ = json.NewEncoder(writer).Encode(remoteJob{ID: "remote-1", Status: remoteQueued})
		case http.MethodDelete:
			canceled++
			writer.WriteHeader(http.StatusNoContent)
		}
	})
	media.assets["asset-src"] = videoAsset()
	media.inputs["asset-src"] = writeTempFile(t, "clip")

	if _, err := service.Start(context.Background(), "p1", "asset-src", StartRequest{}); err != nil {
		t.Fatalf("Start: %v", err)
	}
	job, err := service.Cancel(context.Background(), "p1", "job-1")
	if err != nil {
		t.Fatalf("Cancel: %v", err)
	}
	if job.Status != "canceled" || canceled != 1 {
		t.Fatalf("job = %+v, canceled = %d", job, canceled)
	}
	record, _ := repo.GetUpscaleJob("p1", "job-1")
	if record.Status != "canceled" {
		t.Fatalf("record status = %s", record.Status)
	}
}

func TestHealthReportsUnreachable(t *testing.T) {
	service, _, _ := newTestService(t, func(writer http.ResponseWriter, _ *http.Request) {
		writer.WriteHeader(http.StatusInternalServerError)
	})
	health := service.Health(context.Background())
	if health.Reachable || health.Message == "" {
		t.Fatalf("health = %+v", health)
	}
}

func TestResolveParamsDefaultsAndValidation(t *testing.T) {
	service, _, _ := newTestService(t, func(http.ResponseWriter, *http.Request) {})
	cases := []struct {
		name     string
		kind     string
		request  StartRequest
		wantMode string
		wantErr  bool
	}{
		{name: "video default", kind: "video", request: StartRequest{}, wantMode: upscaleModeFast},
		{name: "video quality", kind: "video", request: StartRequest{Mode: "quality"}, wantMode: "quality"},
		{name: "image ignores dtype", kind: "image", request: StartRequest{Dtype: "bf16"}},
		{name: "bad scale", kind: "video", request: StartRequest{Scale: 3}, wantErr: true},
		{name: "bad dtype", kind: "video", request: StartRequest{Dtype: "fp16"}, wantErr: true},
		{name: "bad mode", kind: "video", request: StartRequest{Mode: "turbo"}, wantErr: true},
		{name: "audio rejected", kind: "audio", request: StartRequest{}, wantErr: true},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			params, err := service.resolveParams(testCase.kind, testCase.request)
			if testCase.wantErr {
				if err == nil {
					t.Fatalf("expected error, got %+v", params)
				}
				var invalid InvalidRequestError
				if !asInvalid(err, &invalid) {
					t.Fatalf("error type = %T", err)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if params.Scale != 2 {
				t.Fatalf("scale = %d", params.Scale)
			}
			if params.Mode != testCase.wantMode {
				t.Fatalf("mode = %q, want %q", params.Mode, testCase.wantMode)
			}
		})
	}
}

func TestResultFilenameAddsResolution(t *testing.T) {
	cases := []struct {
		name       string
		sourceName string
		sourceID   string
		params     domain.UpscaleParams
		width      int
		height     int
		want       string
	}{
		{
			name: "video with dimensions", sourceName: "clip.mp4", sourceID: "asset-src",
			params: domain.UpscaleParams{Kind: "video", Scale: 2}, width: 2560, height: 1440,
			want: "clip-upscale-2x-2560x1440.mp4",
		},
		{
			name: "image with dimensions", sourceName: "帧 01.png", sourceID: "asset-src",
			params: domain.UpscaleParams{Kind: "image", Scale: 4}, width: 5120, height: 2880,
			want: "帧 01-upscale-4x-5120x2880.png",
		},
		{
			name: "missing dimensions falls back", sourceName: "clip.mp4", sourceID: "asset-src",
			params: domain.UpscaleParams{Kind: "video", Scale: 2},
			want:   "clip-upscale-2x.mp4",
		},
		{
			name: "empty name uses asset id", sourceName: "   ", sourceID: "asset-9",
			params: domain.UpscaleParams{Kind: "image", Scale: 2}, width: 10, height: 20,
			want: "asset-9-upscale-2x-10x20.png",
		},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			got := resultFilename(testCase.sourceName, testCase.sourceID, testCase.params, testCase.width, testCase.height)
			if got != testCase.want {
				t.Fatalf("name = %q, want %q", got, testCase.want)
			}
		})
	}
}

func asInvalid(err error, target *InvalidRequestError) bool {
	value, ok := err.(InvalidRequestError)
	if ok {
		*target = value
	}
	return ok
}

func TestResumeUnfinishedWithoutRepositoryDoesNotPanic(t *testing.T) {
	var nilService *Service
	if got := nilService.ResumeUnfinished(context.Background(), 5); got != 0 {
		t.Fatalf("nil service should resume nothing, got %d", got)
	}
	// 工作区数据库打不开时仓库为空，worker 仍会按周期调用；这里必须降级而不是崩溃。
	broken := &Service{}
	if got := broken.ResumeUnfinished(context.Background(), 5); got != 0 {
		t.Fatalf("service without repository should resume nothing, got %d", got)
	}
}
