package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// upscaleStub 模拟独立超分微服务：一次任务从排队到成功只需两次轮询。
type upscaleStub struct {
	polls   atomic.Int32
	cancel  atomic.Int32
	uploads atomic.Int32
	t       *testing.T
}

func (stub *upscaleStub) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/v1/health", func(writer http.ResponseWriter, _ *http.Request) {
		stub.writeJSON(writer, map[string]any{
			"status":  "ok",
			"model":   "flashvsr",
			"dtype":   "fp8",
			"device":  "cuda:0",
			"version": "stub-1",
		})
	})
	mux.HandleFunc("/v1/jobs", func(writer http.ResponseWriter, request *http.Request) {
		if request.Method != http.MethodPost {
			writer.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		if err := request.ParseMultipartForm(8 << 20); err != nil {
			writer.WriteHeader(http.StatusBadRequest)
			return
		}
		if _, _, err := request.FormFile("file"); err != nil {
			writer.WriteHeader(http.StatusBadRequest)
			return
		}
		stub.uploads.Add(1)
		stub.writeJSON(writer, map[string]any{"job_id": "remote-1", "status": "queued", "progress": 0})
	})
	mux.HandleFunc("/v1/jobs/remote-1", func(writer http.ResponseWriter, request *http.Request) {
		switch request.Method {
		case http.MethodDelete:
			stub.cancel.Add(1)
			writer.WriteHeader(http.StatusNoContent)
		default:
			progress := 0.5
			status := "running"
			payload := map[string]any{"job_id": "remote-1", "status": status, "progress": progress}
			if stub.polls.Add(1) > 1 {
				// 成功时按契约回报输出尺寸，用于结果命名。
				progress, status = 1, "succeeded"
				payload = map[string]any{
					"job_id":   "remote-1",
					"status":   status,
					"progress": progress,
					"width":    2560,
					"height":   1440,
				}
			}
			stub.writeJSON(writer, payload)
		}
	})
	mux.HandleFunc("/v1/jobs/remote-1/result", func(writer http.ResponseWriter, _ *http.Request) {
		writer.Header().Set("Content-Type", "video/mp4")
		_, _ = writer.Write([]byte("upscaled bytes"))
	})
	return mux
}

func (stub *upscaleStub) writeJSON(writer http.ResponseWriter, payload any) {
	writer.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(writer).Encode(payload); err != nil {
		stub.t.Errorf("writing stub response: %v", err)
	}
}

// TestUpscaleEndToEnd 走真实路由：上传素材 → 提交超分 → 轮询 → 结果入库为新素材。
func TestUpscaleEndToEnd(t *testing.T) {
	stub := &upscaleStub{t: t}
	server := httptest.NewServer(stub.handler())
	t.Cleanup(server.Close)

	dbPath := filepath.Join(t.TempDir(), "app.db")
	handler := newIsolatedHandler(t, nil, Config{
		SettingsDBPath:          dbPath,
		MediaDir:                filepath.Join(filepath.Dir(dbPath), "assets"),
		WorkspaceDir:            filepath.Join(filepath.Dir(dbPath), "workspace"),
		ModelPlatforms:          []string{"mediago"},
		DisableGenerationWorker: true,
		DisableWorkspaceWatcher: true,
		agentRunner:             fakeAgentRunner{},
		documentOperationRunner: fakeDocumentOperationRunner{},
		Upscale: UpscaleSettings{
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
		},
	})
	closeTestHandler(t, handler)

	health := requestJSON(t, handler, http.MethodGet, "/api/v1/upscale/health", "")
	defer health.Body.Close()
	if health.StatusCode != http.StatusOK {
		t.Fatalf("health status = %d: %s", health.StatusCode, readBody(t, health.Body))
	}
	var healthEnvelope struct {
		Data struct {
			Enabled   bool   `json:"enabled"`
			Reachable bool   `json:"reachable"`
			Model     string `json:"model"`
		} `json:"data"`
	}
	if err := json.NewDecoder(health.Body).Decode(&healthEnvelope); err != nil {
		t.Fatalf("decoding health: %v", err)
	}
	if !healthEnvelope.Data.Enabled || !healthEnvelope.Data.Reachable || healthEnvelope.Data.Model != "flashvsr" {
		t.Fatalf("health = %+v", healthEnvelope.Data)
	}

	project, _ := createProjectForUpscale(t, handler)
	asset := uploadVideoAssetForTest(t, handler, project, "clip.mp4")

	start := requestJSON(t, handler, http.MethodPost,
		"/api/v1/projects/"+project+"/media-assets/"+asset.ID+"/upscale", `{"scale":2,"dtype":"fp8"}`)
	defer start.Body.Close()
	if start.StatusCode != http.StatusOK {
		t.Fatalf("start status = %d: %s", start.StatusCode, readBody(t, start.Body))
	}
	var startEnvelope struct {
		Data struct {
			ID     string `json:"id"`
			Status string `json:"status"`
		} `json:"data"`
	}
	if err := json.NewDecoder(start.Body).Decode(&startEnvelope); err != nil {
		t.Fatalf("decoding start: %v", err)
	}
	if startEnvelope.Data.ID == "" || startEnvelope.Data.Status != "queued" {
		t.Fatalf("start = %+v", startEnvelope.Data)
	}

	// 第一次轮询仍是 running，第二次才成功并入库。
	for attempt := 0; attempt < 3; attempt++ {
		job := requestJSON(t, handler, http.MethodGet,
			"/api/v1/projects/"+project+"/upscale-jobs/"+startEnvelope.Data.ID, "")
		var envelope struct {
			Data struct {
				Status  string `json:"status"`
				AssetID string `json:"assetId"`
				Asset   *struct {
					ID        string `json:"id"`
					Filename  string `json:"filename"`
					ProjectID string `json:"projectId"`
				} `json:"asset"`
			} `json:"data"`
		}
		err := json.NewDecoder(job.Body).Decode(&envelope)
		job.Body.Close()
		if err != nil {
			t.Fatalf("decoding job: %v", err)
		}
		if envelope.Data.Status == "succeeded" {
			if envelope.Data.Asset == nil || envelope.Data.Asset.ID == "" {
				t.Fatalf("succeeded without asset: %+v", envelope.Data)
			}
			if envelope.Data.Asset.ProjectID != project {
				t.Fatalf("asset project = %s", envelope.Data.Asset.ProjectID)
			}
			if !strings.Contains(envelope.Data.Asset.Filename, "upscale-2x-2560x1440") {
				t.Fatalf("asset filename = %s", envelope.Data.Asset.Filename)
			}
			if stub.uploads.Load() != 1 {
				t.Fatalf("uploads = %d", stub.uploads.Load())
			}
			return
		}
	}
	t.Fatal("upscale job never succeeded")
}

// createProjectForUpscale 建一个真实项目目录，返回项目 ID。
func createProjectForUpscale(t *testing.T, handler http.Handler) (string, string) {
	t.Helper()
	record, dir := createExternalProjectForTest(t, handler, "超分联调")
	return record.ID, dir
}
