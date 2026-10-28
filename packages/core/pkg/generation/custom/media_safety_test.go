package custom

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

func TestFallbackNeverResubmitsMappedAcceptedTask(t *testing.T) {
	for _, body := range []string{`{"job":{"ticket":"paid"},"error":{"code":"invalid_parameter"}}`, `{"job":{"phase":"working"},"error":{"code":"invalid_parameter"}}`} {
		count := 0
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			count++
			w.WriteHeader(422)
			_, _ = io.WriteString(w, body)
		}))
		d := decodeV2(t, `[{"id":"clip","name":"Clip","capabilities":{"output":["video"]},"requestOverride":{"submitPath":"/jobs"},"resultOverride":{"taskIDPaths":["job.ticket"],"statusKeys":["job.phase"],"statusValues":{"working":"running"}}}]`)
		d.BaseURL = server.URL
		p := &AsyncMediaProvider{Definition: d, Model: d.Models[0]}
		_, _ = p.Generate(context.Background(), generation.Request{Prompt: "p"})
		server.Close()
		if count != 1 {
			t.Fatalf("paid request duplicated: calls=%d", count)
		}
	}
}

func TestDefaultSubmitHonorsReadOnlyPollAndDownloadOverridesAfterRestart(t *testing.T) {
	paths := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths = append(paths, r.URL.Path)
		switch r.URL.Path {
		case "/jobs":
			_, _ = io.WriteString(w, `{"id":"paid","status":"queued"}`)
		case "/tasks/paid":
			_, _ = io.WriteString(w, `{"status":"completed"}`)
		case "/files/paid":
			_, _ = io.WriteString(w, `{"base64":"dmlkZW8=","mime_type":"video/webm"}`)
		default:
			w.WriteHeader(404)
		}
	}))
	defer server.Close()
	d := decodeV2(t, `[{"id":"clip","capabilities":{"output":["video"]},"requestOverride":{"ratioField":"ratio"},"resultOverride":{"pollPath":"/tasks/{id}","contentPath":"/files/{id}"}}]`)
	d.BaseURL = server.URL
	p := &AsyncMediaProvider{Definition: d, Model: d.Models[0]}
	started, err := p.Generate(context.Background(), generation.Request{Prompt: "p"})
	if err != nil {
		t.Fatal(err)
	}
	resumed := &AsyncMediaProvider{Definition: d, Model: d.Models[0]}
	done, err := resumed.Get(context.Background(), started.ID)
	if err != nil || len(done.Assets) != 1 {
		t.Fatalf("accepted job stranded: %v / %v", paths, err)
	}
	if strings.Join(paths, ",") != "/jobs,/tasks/paid,/files/paid" {
		t.Fatalf("paths=%v", paths)
	}
}

func TestNestedResultsPreservePerAssetMIME(t *testing.T) {
	p := &AsyncMediaProvider{Model: videoModel()}
	assets, err := p.decodeAssets(map[string]any{"data": []any{map[string]any{"url": "https://example.com/a.webm", "mime_type": "video/webm"}}})
	if err != nil || len(assets) != 1 || assets[0].MIMEType != "video/webm" {
		t.Fatalf("asset=%+v err=%v", assets, err)
	}
}

func TestImageLimitDoesNotCountVideoReferences(t *testing.T) {
	model := videoModel()
	model.MaxReferenceImages = 1
	model.Capabilities = &Capabilities{
		Input:      []string{"image", "video"},
		Output:     []generation.Kind{generation.KindVideo},
		Operations: []string{"generate"},
	}
	p := &AsyncMediaProvider{Model: model}
	_, err := p.payload(generation.Request{
		Prompt: "p",
		ReferenceMedia: []generation.ReferenceMedia{
			{Kind: generation.KindImage, URL: "https://example.com/a.png"},
			{Kind: generation.KindVideo, URL: "https://example.com/b.mp4"},
		},
	})
	if err != nil {
		t.Fatalf("视频参考不应占用图片上限: %v", err)
	}
}

func TestDocumentedSubmitPathSkipsDefaultThatWouldAcceptWrongShape(t *testing.T) {
	paths := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths = append(paths, r.URL.Path)
		_, _ = io.WriteString(w, "{\"id\":\"accepted\",\"status\":\"queued\"}")
	}))
	defer server.Close()
	d := decodeV2(t, "[{\"id\":\"clip\",\"name\":\"Clip\",\"capabilities\":{\"output\":[\"video\"]},\"requestOverride\":{\"submitPath\":\"/jobs\"}}]")
	d.BaseURL = server.URL
	p := &AsyncMediaProvider{Definition: d, Model: d.Models[0]}
	if _, err := p.Generate(context.Background(), generation.Request{Prompt: "p"}); err != nil {
		t.Fatal(err)
	}
	if strings.Join(paths, ",") != "/jobs" {
		t.Fatalf("submitted to %v; documented path should be the only paid request", paths)
	}
}
