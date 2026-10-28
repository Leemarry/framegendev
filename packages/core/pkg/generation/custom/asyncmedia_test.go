package custom

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

func mediaDefinition(model Model) Definition {
	return Definition{SchemaVersion: 1, ID: "relay", Name: "Relay", BaseURL: "https://relay.example.com/v1", Enabled: true, Models: []Model{model}}
}

func videoModel() Model {
	return Model{
		ID: "seedance-2.0", Name: "Seedance", Kind: generation.KindVideo, Protocol: Videos,
		Generation: true, MaxReferenceImages: 3,
		Durations: []string{"5", "10"}, Ratios: []string{"16:9", "9:16"}, Resolutions: []string{"720p"},
	}
}

func audioModel() Model {
	return Model{
		ID: "music-1", Name: "Music", Kind: generation.KindAudio, Protocol: Audios,
		Generation: true, Durations: []string{"30", "60"},
		SubmitPath: "/music/generations", PollPath: "/music/generations/{id}",
	}
}

func TestAsyncMediaDefinitionValidation(t *testing.T) {
	for _, test := range []struct {
		name   string
		model  func() Model
		mutate func(*Model)
		reason string
	}{
		{"合法视频模型", videoModel, func(*Model) {}, ""},
		{"合法音频模型", audioModel, func(*Model) {}, ""},
		{"视频缺少生成能力", videoModel, func(m *Model) { m.Generation = false }, "视频协议与模型能力不匹配"},
		{"视频声明流式", videoModel, func(m *Model) { m.Streaming = true }, "视频协议与模型能力不匹配"},
		{"视频声明图片编辑", videoModel, func(m *Model) { m.Editing = true }, "视频协议与模型能力不匹配"},
		{"视频 kind 不是视频", videoModel, func(m *Model) { m.Kind = generation.KindImage }, "视频协议与模型能力不匹配"},
		{"音频 kind 不是音频", audioModel, func(m *Model) { m.Kind = generation.KindVideo }, "音频协议与模型能力不匹配"},
		{"音频缺少查询路径", audioModel, func(m *Model) { m.PollPath = "" }, "音频接口没有统一布局"},
		{"音频缺少提交路径", audioModel, func(m *Model) { m.SubmitPath = "" }, "音频接口没有统一布局"},
		{"音频声明参考素材", audioModel, func(m *Model) { m.MaxReferenceImages = 2 }, "音频协议暂不支持参考素材"},
		{"参考素材超上限", videoModel, func(m *Model) { m.MaxReferenceImages = 31 }, "参考素材数量需在 0 至 30 之间"},
		{"路径缺少斜杠", videoModel, func(m *Model) { m.SubmitPath = "videos" }, "接口路径需以 / 开头"},
		{"路径含空白", videoModel, func(m *Model) { m.PollPath = "/videos/ {id}" }, "接口路径不能包含空白字符"},
		{"查询路径缺少占位符", videoModel, func(m *Model) { m.PollPath = "/videos" }, "查询路径需包含 {id} 占位符"},
		{"下载路径缺少占位符", videoModel, func(m *Model) { m.ContentPath = "/videos/content" }, "下载路径需包含 {id} 占位符"},
	} {
		t.Run(test.name, func(t *testing.T) {
			model := test.model()
			test.mutate(&model)
			err := mediaDefinition(model).Validate()
			if test.reason == "" {
				if err != nil {
					t.Fatalf("valid definition rejected: %v", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), test.reason) {
				t.Fatalf("err = %v, want %q", err, test.reason)
			}
		})
	}
}

func TestAsyncMediaRouteIsAsyncAndExposesDeclaredParams(t *testing.T) {
	video := mediaDefinition(videoModel()).Route(videoModel())
	if !video.Async {
		t.Fatal("video route must be asynchronous")
	}
	if !video.SupportsReferenceURLs || video.MaxReferenceURLs != 3 {
		t.Fatalf("reference support = %v/%d", video.SupportsReferenceURLs, video.MaxReferenceURLs)
	}
	got := map[string][]string{}
	for _, param := range video.Params {
		for _, option := range param.Options {
			got[param.Name] = append(got[param.Name], option.Value)
		}
	}
	for name, want := range map[string][]string{"duration": {"5", "10"}, "aspectRatio": {"16:9", "9:16"}, "resolution": {"720p"}} {
		if strings.Join(got[name], ",") != strings.Join(want, ",") {
			t.Fatalf("%s options = %v, want %v", name, got[name], want)
		}
	}

	audio := mediaDefinition(audioModel()).Route(audioModel())
	if !audio.Async || audio.Kind != generation.KindAudio {
		t.Fatalf("audio route async=%v kind=%v", audio.Async, audio.Kind)
	}
	if audio.SupportsReferenceURLs {
		t.Fatal("audio route must not advertise reference support")
	}
	if len(audio.Params) != 1 || audio.Params[0].Name != "duration" {
		t.Fatalf("audio params = %+v", audio.Params)
	}
}

func TestAsyncMediaSubmitBuildsPayloadFromParams(t *testing.T) {
	var body map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/videos" || r.Method != http.MethodPost {
			t.Errorf("unexpected %s %s", r.Method, r.URL.Path)
		}
		if r.Header.Get("Authorization") != "Bearer test-key" {
			t.Error("missing bearer")
		}
		raw, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(raw, &body)
		_, _ = io.WriteString(w, `{"task_id":"task-1","status":"queued"}`)
	}))
	defer server.Close()

	provider := &AsyncMediaProvider{Definition: Definition{BaseURL: server.URL + "/v1"}, Model: videoModel(), APIKey: "test-key"}
	response, err := provider.Generate(context.Background(), generation.Request{
		RouteID: "route-1", Prompt: "a cat",
		ReferenceURLs: []string{"https://cdn.example.com/a.png"},
		Params: map[string]any{
			"duration": "10", "aspectRatio": "16:9", "resolution": "720p",
			"negativePrompt": "blur", "generateAudio": true, "watermark": false, "seed": 42,
		},
	})
	if err != nil {
		t.Fatalf("generate: %v", err)
	}
	for key, want := range map[string]any{
		"model": "seedance-2.0", "prompt": "a cat", "duration": float64(10),
		"aspect_ratio": "16:9", "resolution": "720p", "negative_prompt": "blur",
		"generate_audio": true, "watermark": false, "seed": float64(42),
	} {
		if body[key] != want {
			t.Errorf("payload[%q] = %v, want %v", key, body[key], want)
		}
	}
	refs, ok := body["image_urls"].([]any)
	if !ok || len(refs) != 1 || refs[0] != "https://cdn.example.com/a.png" {
		t.Fatalf("image_urls = %v", body["image_urls"])
	}
	if response.ID != "route-1:task-1" {
		t.Fatalf("response id = %q", response.ID)
	}
	if response.Status != "submitted" {
		t.Fatalf("response status = %q", response.Status)
	}
}

func TestAsyncMediaAudioSubmitUsesConfiguredEndpoint(t *testing.T) {
	var body map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/music/generations" {
			t.Errorf("unexpected path %s", r.URL.Path)
		}
		raw, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(raw, &body)
		_, _ = io.WriteString(w, `{"audio_id":"a-1","state":"in_progress"}`)
	}))
	defer server.Close()

	provider := &AsyncMediaProvider{Definition: Definition{BaseURL: server.URL + "/v1"}, Model: audioModel()}
	response, err := provider.Generate(context.Background(), generation.Request{RouteID: "r", Prompt: "lofi", Params: map[string]any{"duration": "30"}})
	if err != nil {
		t.Fatalf("generate: %v", err)
	}
	if body["duration"] != float64(30) || body["model"] != "music-1" {
		t.Fatalf("payload = %v", body)
	}
	if response.ID != "r:a-1" || response.Status != "running" {
		t.Fatalf("response = %+v", response)
	}
}

func TestAsyncMediaSubmitReadsTaskIDFromNestedShapes(t *testing.T) {
	for _, test := range []struct{ name, body, want string }{
		{"顶层 id", `{"id":"a"}`, "a"},
		{"task_id", `{"task_id":"b"}`, "b"},
		{"video_id", `{"video_id":"c"}`, "c"},
		{"audio_id", `{"audio_id":"f"}`, "f"},
		{"data 内嵌", `{"data":{"id":"d"}}`, "d"},
		{"generation_id", `{"generation_id":"e"}`, "e"},
	} {
		t.Run(test.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				_, _ = io.WriteString(w, test.body)
			}))
			defer server.Close()
			provider := &AsyncMediaProvider{Definition: Definition{BaseURL: server.URL}, Model: videoModel()}
			response, err := provider.Generate(context.Background(), generation.Request{RouteID: "r", Prompt: "p"})
			if err != nil {
				t.Fatalf("generate: %v", err)
			}
			if response.ID != "r:"+test.want {
				t.Fatalf("id = %q", response.ID)
			}
		})
	}
}

func TestAsyncMediaSubmitRejectsMissingTaskIDAndUpstreamError(t *testing.T) {
	for _, test := range []struct{ name, body string }{
		{"没有任务 ID", `{"status":"queued"}`},
		{"上游报错", `{"error":{"message":"积分不足"}}`},
	} {
		t.Run(test.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				_, _ = io.WriteString(w, test.body)
			}))
			defer server.Close()
			provider := &AsyncMediaProvider{Definition: Definition{BaseURL: server.URL}, Model: videoModel()}
			if _, err := provider.Generate(context.Background(), generation.Request{Prompt: "p"}); err == nil {
				t.Fatal("accepted an unusable response")
			}
		})
	}
}

func TestAsyncMediaGenerateGuardsLocalCapabilities(t *testing.T) {
	provider := &AsyncMediaProvider{Definition: Definition{BaseURL: "https://relay.example.com"}, Model: videoModel()}
	for _, test := range []struct {
		name    string
		request generation.Request
		reason  string
	}{
		{"空提示词", generation.Request{Prompt: "  "}, "prompt is required"},
		{"模型不一致", generation.Request{Prompt: "p", Model: "other"}, "请求模型与配置不一致"},
		{"参考素材超出声明", generation.Request{Prompt: "p", ReferenceURLs: []string{"a", "b", "c", "d"}}, "最多 3"},
	} {
		t.Run(test.name, func(t *testing.T) {
			_, err := provider.Generate(context.Background(), test.request)
			if err == nil || !strings.Contains(err.Error(), test.reason) {
				t.Fatalf("err = %v, want %q", err, test.reason)
			}
		})
	}
	noReference := videoModel()
	noReference.MaxReferenceImages = 0
	zero := 0
	noReference.Capabilities = &Capabilities{Params: CapabilityParams{MaxReferenceImages: &zero}}
	provider = &AsyncMediaProvider{Definition: Definition{BaseURL: "https://relay.example.com"}, Model: noReference}
	if _, err := provider.Generate(context.Background(), generation.Request{Prompt: "p", ReferenceURLs: []string{"a"}}); err == nil || !strings.Contains(err.Error(), "不支持参考图片") {
		t.Fatalf("err = %v", err)
	}
}

func TestAsyncMediaAudioWithoutConfiguredEndpointFails(t *testing.T) {
	model := audioModel()
	model.SubmitPath = ""
	model.PollPath = ""
	provider := &AsyncMediaProvider{Definition: Definition{BaseURL: "https://relay.example.com"}, Model: model}
	if _, err := provider.Generate(context.Background(), generation.Request{Prompt: "p"}); err == nil || !strings.Contains(err.Error(), "未配置音频提交路径") {
		t.Fatalf("err = %v", err)
	}
	if _, err := provider.Get(context.Background(), "r:task"); err == nil || !strings.Contains(err.Error(), "未配置音频查询路径") {
		t.Fatalf("err = %v", err)
	}
}

func TestAsyncMediaStatusPolling(t *testing.T) {
	for _, test := range []struct {
		name       string
		body       string
		wantStatus string
		wantURL    string
		wantErr    bool
	}{
		{"排队中", `{"status":"queued"}`, "submitted", "", false},
		{"执行中", `{"state":"in_progress"}`, "running", "", false},
		{"data 内嵌执行中", `{"data":{"status":"processing"}}`, "running", "", false},
		{"完成并给出 url", `{"status":"succeeded","url":"https://cdn.example.com/v.mp4"}`, "completed", "https://cdn.example.com/v.mp4", false},
		{"完成并给出嵌套 url", `{"status":"completed","output":{"url":"https://cdn.example.com/x.mp4"}}`, "completed", "https://cdn.example.com/x.mp4", false},
		{"完成并给出数组结果", `{"status":"success","data":[{"url":"https://cdn.example.com/y.mp4"}]}`, "completed", "https://cdn.example.com/y.mp4", false},
		{"失败", `{"status":"failed","error":"上游拒绝"}`, "failed", "", false},
	} {
		t.Run(test.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/videos/abc" {
					t.Errorf("polled %s", r.URL.Path)
				}
				_, _ = io.WriteString(w, test.body)
			}))
			defer server.Close()
			provider := &AsyncMediaProvider{Definition: Definition{BaseURL: server.URL}, Model: videoModel()}
			response, err := provider.Get(context.Background(), "route-1:abc")
			if test.wantErr {
				if err == nil {
					t.Fatal("expected failure")
				}
				return
			}
			if err != nil {
				t.Fatalf("get: %v", err)
			}
			if response.Status != test.wantStatus {
				t.Fatalf("status = %q, want %q", response.Status, test.wantStatus)
			}
			if test.wantURL == "" {
				return
			}
			if len(response.Assets) != 1 || response.Assets[0].URL != test.wantURL {
				t.Fatalf("assets = %+v", response.Assets)
			}
		})
	}
}

func TestAsyncMediaCompletedWithoutURLDownloadsContent(t *testing.T) {
	payload := []byte("fake-mp4-bytes")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/videos/abc":
			_, _ = io.WriteString(w, `{"status":"completed"}`)
		case "/videos/abc/content":
			if r.Header.Get("Authorization") != "Bearer test-key" {
				t.Error("content download must be authenticated")
			}
			w.Header().Set("Content-Type", "video/mp4")
			_, _ = w.Write(payload)
		default:
			t.Errorf("unexpected path %s", r.URL.Path)
		}
	}))
	defer server.Close()

	model := videoModel()
	model.ContentPath = "/videos/{id}/content"
	provider := &AsyncMediaProvider{Definition: Definition{BaseURL: server.URL}, Model: model, APIKey: "test-key"}
	response, err := provider.Get(context.Background(), "abc")
	if err != nil {
		t.Fatalf("get: %v", err)
	}
	if len(response.Assets) != 1 {
		t.Fatalf("assets = %+v", response.Assets)
	}
	asset := response.Assets[0]
	if asset.Kind != generation.KindVideo || asset.MIMEType != "video/mp4" {
		t.Fatalf("asset = %+v", asset)
	}
	decoded, err := base64.StdEncoding.DecodeString(asset.Base64)
	if err != nil || string(decoded) != string(payload) {
		t.Fatalf("base64 payload mismatch: %v", err)
	}
}

func TestAsyncMediaAudioDownloadDefaultsToMPEG(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/music/generations/a-1":
			_, _ = io.WriteString(w, `{"status":"completed"}`)
		case "/music/generations/a-1/content":
			// No Content-Type on purpose: the asset kind decides the fallback.
			_, _ = w.Write([]byte("ID3\x04\x00\x00audio"))
		default:
			t.Errorf("unexpected path %s", r.URL.Path)
		}
	}))
	defer server.Close()

	model := audioModel()
	model.ContentPath = "/music/generations/{id}/content"
	provider := &AsyncMediaProvider{Definition: Definition{BaseURL: server.URL}, Model: model}
	response, err := provider.Get(context.Background(), "a-1")
	if err != nil {
		t.Fatalf("get: %v", err)
	}
	if len(response.Assets) != 1 {
		t.Fatalf("assets = %+v", response.Assets)
	}
	if response.Assets[0].Kind != generation.KindAudio || response.Assets[0].MIMEType != "audio/mpeg" {
		t.Fatalf("asset = %+v", response.Assets[0])
	}
}

func TestAsyncMediaCompletedWithoutURLRejectsEmptyDownloadResult(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"status":"completed"}`)
	}))
	defer server.Close()
	provider := &AsyncMediaProvider{Definition: Definition{BaseURL: server.URL}, Model: videoModel()}
	if _, err := provider.Get(context.Background(), "abc"); err == nil || !strings.Contains(err.Error(), "下载接口") {
		t.Fatalf("err = %v", err)
	}
}

func TestAsyncMediaEndpointsHonourConfiguredPaths(t *testing.T) {
	video := &AsyncMediaProvider{Model: videoModel()}
	if got := video.endpoint("", defaultVideoPollPath, "a b"); got != "/videos/a%20b" {
		t.Fatalf("default poll path = %q", got)
	}
	if got := video.endpoint("/custom/{id}/status", defaultVideoPollPath, "x"); got != "/custom/x/status" {
		t.Fatalf("configured poll path = %q", got)
	}
	if got := video.endpoint("", defaultVideoSubmitPath, ""); got != "/videos" {
		t.Fatalf("submit path = %q", got)
	}
	audio := &AsyncMediaProvider{Model: audioModel()}
	if got := audio.endpoint("", defaultVideoSubmitPath, ""); got != "" {
		t.Fatalf("audio must not inherit the video default, got %q", got)
	}
}
