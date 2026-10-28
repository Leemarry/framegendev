package custom

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

func TestOpenAIVideosUsesDistinctReferenceAndParameterFields(t *testing.T) {
	var body map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/videos" {
			t.Errorf("path=%s", r.URL.Path)
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		_, _ = w.Write([]byte(`{"id":"job-1","status":"queued"}`))
	}))
	defer server.Close()
	model := Model{ID: "video-model", Name: "Video", Kind: generation.KindVideo, Protocol: OpenAIVideos, Capabilities: &Capabilities{Input: []string{"text", "image"}, Output: []generation.Kind{generation.KindVideo}}}
	d := Definition{SchemaVersion: 2, ID: "test", Name: "Test", BaseURL: server.URL + "/v1", Enabled: true, Models: []Model{model}}
	if err := d.Validate(); err != nil {
		t.Fatal(err)
	}
	_, err := (&AsyncMediaProvider{Definition: d, Model: model}).Generate(context.Background(), generation.Request{Prompt: "hello", ReferenceURLs: []string{"https://example.com/frame.png"}, Params: map[string]any{"duration": "8", "size": "1280x720"}})
	if err != nil {
		t.Fatal(err)
	}
	if body["seconds"] != "8" || body["size"] != "1280x720" || body["duration"] != nil || body["image_urls"] != nil {
		t.Fatalf("wrong OpenAI body: %#v", body)
	}
	ref, ok := body["input_reference"].(map[string]any)
	if !ok || ref["image_url"] != "https://example.com/frame.png" {
		t.Fatalf("wrong input_reference: %#v", body["input_reference"])
	}
}
