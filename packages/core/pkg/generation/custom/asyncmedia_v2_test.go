package custom

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

func TestTypedReferencesKeepRolesAndNestedWireFields(t *testing.T) {
	d := decodeV2(t, `[{"id":"clip","name":"Clip","capabilities":{"output":["video"],"unknown":true},"requestOverride":{"imagesField":"metadata.content.images","videosField":"videos","audiosField":"audios","firstFrameField":"first_frame","lastFrameField":"last_frame","promptReferenceTemplate":{"image":"@图片{index}","video":"@视频{index}","audio":"@音频{index}"}}}]`)
	p := &AsyncMediaProvider{Definition: d, Model: d.Normalize().Models[0]}
	payload, err := p.payload(generation.Request{Prompt: "animate", ReferenceMedia: []generation.ReferenceMedia{
		{Kind: generation.KindImage, Role: generation.ReferenceRoleFirstFrame, URL: "https://assets.example/start.png"},
		{Kind: generation.KindImage, Role: generation.ReferenceRoleLastFrame, URL: "https://assets.example/end.png"},
		{Kind: generation.KindImage, URL: "https://assets.example/ref.png"},
		{Kind: generation.KindVideo, URL: "https://assets.example/ref.mp4"},
		{Kind: generation.KindAudio, Base64: "YXVkaW8=", MIMEType: "audio/mpeg"},
	}})
	if err != nil {
		t.Fatal(err)
	}
	if digPath(payload, "first_frame") != "https://assets.example/start.png" || digPath(payload, "last_frame") != "https://assets.example/end.png" {
		t.Fatalf("frames lost: %+v", payload)
	}
	nested, ok := payload["metadata"].(map[string]any)
	if !ok {
		t.Fatalf("nested path written literally: %+v", payload)
	}
	content := nested["content"].(map[string]any)
	if !reflect.DeepEqual(content["images"], []string{"https://assets.example/ref.png"}) {
		t.Fatalf("frames duplicated as references: %+v", payload)
	}
	if !reflect.DeepEqual(payload["audios"], []string{"data:audio/mpeg;base64,YXVkaW8="}) {
		t.Fatalf("audio bytes lost: %+v", payload)
	}
	if prompt, _ := payload["prompt"].(string); !strings.Contains(prompt, "@图片3") || !strings.Contains(prompt, "@视频1") || !strings.Contains(prompt, "@音频1") {
		t.Fatalf("reference tokens missing: %s", prompt)
	}
}

func TestRequestTemplateBuildsPromptAndNamedReferences(t *testing.T) {
	d := decodeV2(t, `[{"id":"clip","name":"Clip","capabilities":{"output":["video"],"unknown":true},"requestOverride":{"requestTemplate":{"contentField":"contents","items":[{"source":"prompt","type":"prompt","textField":"text"},{"source":"references","kind":"image","type":"refer_image","urlField":"image_url","roleField":"role","role":"@{name}"}]}}}]`)
	p := &AsyncMediaProvider{Definition: d, Model: d.Normalize().Models[0]}
	payload, err := p.payload(generation.Request{Prompt: "animate", ReferenceMedia: []generation.ReferenceMedia{{Kind: generation.KindImage, ReferenceName: "吴桂兰", URL: "https://assets.example/a.png"}}})
	if err != nil {
		t.Fatal(err)
	}
	contents, ok := payload["contents"].([]any)
	if !ok || len(contents) != 2 {
		t.Fatalf("contents=%#v", payload["contents"])
	}
	last := contents[1].(map[string]any)
	if last["role"] != "@吴桂兰" || last["image_url"] != "https://assets.example/a.png" {
		t.Fatalf("reference item=%#v", last)
	}
}

func TestAsyncMediaNormalizesAllResultShapes(t *testing.T) {
	for _, body := range []string{
		`[{"url":"https://assets.example/a.mp4"},{"url":"https://assets.example/b.mp4"}]`,
		`{"status":"completed","data":{"b64_json":"dmlkZW8=","mime_type":"video/webm"}}`,
		`{"status":"completed","url":"data:video/webm;base64,dmlkZW8="}`,
		`{"status":"completed","result":[{"url":"https://assets.example/a.mp4"},{"url":"https://assets.example/b.mp4"}]}`,
	} {
		t.Run(body, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, body) }))
			defer server.Close()
			p := &AsyncMediaProvider{Definition: Definition{BaseURL: server.URL}, Model: videoModel()}
			result, err := p.Generate(context.Background(), generation.Request{Prompt: "p"})
			if err != nil {
				t.Fatal(err)
			}
			if result.Status != "completed" || len(result.Assets) == 0 {
				t.Fatalf("result %+v", result)
			}
			arrayResult := strings.Contains(body, "result") || strings.HasPrefix(body, "[")
			if arrayResult && len(result.Assets) != 2 {
				t.Fatalf("array assets lost: %+v", result)
			}
			if !arrayResult && (result.Assets[0].Base64 != "dmlkZW8=" || result.Assets[0].MIMEType != "video/webm") {
				t.Fatalf("bytes/MIME lost: %+v", result.Assets)
			}
		})
	}
}

func TestPollingNormalizesUnknownStatusAndResultWithoutStatus(t *testing.T) {
	for _, tc := range []struct{ body, status string }{
		{`{"status":"submitting"}`, "submitted"},
		{`{"status":"unrecognized"}`, "submitted"},
		{`{"data":{"url":"https://example.com/result.mp4"}}`, "completed"},
	} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, tc.body) }))
		result, err := (&AsyncMediaProvider{Definition: Definition{BaseURL: server.URL}, Model: videoModel()}).Get(context.Background(), "id")
		server.Close()
		if err != nil || result.Status != tc.status {
			t.Fatalf("result=%+v err=%v", result, err)
		}
	}
}

func TestCompletedTaskUsesDefaultDownloadAndParsesJSON(t *testing.T) {
	for _, download := range []string{`{"data":{"url":"https://assets.example/out.mp4"}}`, `{"base64":"dmlkZW8=","mime_type":"video/mp4"}`} {
		calls := []string{}
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			calls = append(calls, r.URL.Path)
			w.Header().Set("Content-Type", "application/json")
			if strings.HasSuffix(r.URL.Path, "/content") {
				_, _ = io.WriteString(w, download)
			} else {
				_, _ = io.WriteString(w, `{"status":"completed"}`)
			}
		}))
		p := &AsyncMediaProvider{Definition: Definition{BaseURL: server.URL}, Model: videoModel()}
		result, err := p.Get(context.Background(), "abc")
		server.Close()
		if err != nil || len(result.Assets) != 1 {
			t.Fatalf("result=%+v err=%v", result, err)
		}
		if !reflect.DeepEqual(calls, []string{"/videos/abc", "/videos/abc/content"}) {
			t.Fatalf("calls=%v", calls)
		}
	}
}

func TestAsyncConfiguredSubmitNeverResubmits(t *testing.T) {
	for _, tc := range []struct {
		name   string
		status int
		body   string
		want   int
	}{
		{"missing endpoint", 404, `{"error":{"code":"not_found"}}`, 1},
		{"validation rejection", 422, `{"error":{"code":"invalid_parameter","message":"missing images"}}`, 1},
		{"unsupported parameter", 400, `{"error":{"code":"unsupported_parameter","message":"unsupported parameter: aspect_ratio"}}`, 1},
		{"ambiguous 5xx", 503, `{"error":{"message":"unavailable"}}`, 1},
		{"already accepted", 422, `{"task_id":"paid-job","error":{"code":"invalid_parameter"}}`, 1},
		{"accepted queued", 200, `{"id":"paid-job","status":"queued"}`, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := []string{}
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls = append(calls, r.URL.Path)
				if r.URL.Path == "/jobs" {
					w.WriteHeader(tc.status)
					_, _ = io.WriteString(w, tc.body)
					return
				}
				t.Errorf("unexpected fallback path=%s", r.URL.Path)
			}))
			defer server.Close()
			d := decodeV2(t, `[{"id":"clip","name":"Clip","protocolGroup":"video","capabilities":{"output":["video"],"unknown":true}}]`)
			d.BaseURL = server.URL
			p := &AsyncMediaProvider{Definition: d, Model: d.Models[0]}
			_, _ = p.Generate(context.Background(), generation.Request{Prompt: "p"})
			if len(calls) != tc.want || calls[0] != "/jobs" {
				t.Fatalf("configured request must submit once: calls=%v", calls)
			}
		})
	}
}
