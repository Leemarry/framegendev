package custom

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

func TestScriptedMediaCompletesSubmitPollDownloadWithOnePost(t *testing.T) {
	var paths []string
	var submitted map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths = append(paths, r.Method+" "+r.URL.Path)
		switch r.URL.Path {
		case "/jobs":
			if err := json.NewDecoder(r.Body).Decode(&submitted); err != nil {
				t.Error(err)
			}
			_, _ = w.Write([]byte(`{"job":{"ticket":"paid"}}`))
		case "/jobs/paid":
			_, _ = w.Write([]byte(`{"job":{"phase":"done"}}`))
		case "/media/paid":
			w.Header().Set("Content-Type", "video/mp4")
			_, _ = w.Write([]byte("video"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	source := `
function submit(input) { return {method:'POST',path:'/jobs',body:{model:input.model, prompt:input.prompt, pictures:input.references.map(r => ({name:r.referenceName,url:r.url}))}} }
function parseSubmit(response) { return {taskId:response.body.job.ticket,status:'submitted'} }
function poll(input) { return {method:'GET',path:'/jobs/'+encodeURIComponent(input.taskId)} }
function parsePoll(response) { return {taskId:'paid',status:response.body.job.phase === 'done' ? 'completed':'running'} }
function download(input) { return {method:'GET',path:'/media/'+encodeURIComponent(input.taskId)} }
function parseDownload(response) { return {status:'completed',assets:[{kind:'video',base64:response.base64,mimeType:response.contentType}]} }
`
	model := Model{ID: "clip", Name: "Clip", Protocol: ScriptedHTTP, Kind: generation.KindVideo, Script: &ScriptConfig{Version: 1, Source: source}, Capabilities: &Capabilities{Output: []generation.Kind{generation.KindVideo}, Unknown: true}}
	d := Definition{SchemaVersion: 2, ID: "test", Name: "Test", BaseURL: server.URL, Enabled: true, Models: []Model{model}}
	p := &AsyncMediaProvider{Definition: d, Model: model, scriptCommand: scriptTestCommand()}
	started, err := p.Generate(context.Background(), generation.Request{Prompt: "scene", ReferenceMedia: []generation.ReferenceMedia{{Kind: generation.KindImage, Role: generation.ReferenceRoleReference, ReferenceName: "角色", URL: "https://example.com/p.png"}}})
	if err != nil {
		t.Fatal(err)
	}
	done, err := p.Get(context.Background(), started.ID)
	if err != nil || len(done.Assets) != 1 || done.Assets[0].Base64 == "" {
		t.Fatalf("done=%+v err=%v", done, err)
	}
	if !reflect.DeepEqual(paths, []string{"POST /jobs", "GET /jobs/paid", "GET /media/paid"}) {
		t.Fatalf("paths=%v", paths)
	}
	if submitted["model"] != "clip" {
		t.Fatalf("body=%v", submitted)
	}
	refs, _ := submitted["pictures"].([]any)
	if len(refs) != 1 || refs[0].(map[string]any)["name"] != "角色" {
		t.Fatalf("references=%v", refs)
	}
}

func TestScriptedTextReturnsSynchronousText(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"answer":"hello"}`))
	}))
	defer server.Close()
	source := `function submit(input) { return {method:'POST',path:'/text',body:{prompt:input.prompt}} }
function parseSubmit(response) { return {status:'completed',text:response.body.answer} }`
	model := Model{ID: "chat", Name: "Chat", Kind: generation.KindText, Protocol: ScriptedHTTP, Script: &ScriptConfig{Version: 1, Source: source}, Capabilities: &Capabilities{Output: []generation.Kind{generation.KindText}}}
	d := Definition{SchemaVersion: 2, ID: "test", Name: "Test", BaseURL: server.URL, Enabled: true, Models: []Model{model}}
	p := &AsyncMediaProvider{Definition: d, Model: model, scriptCommand: scriptTestCommand()}
	result, err := p.Generate(context.Background(), generation.Request{Prompt: "say hello"})
	if err != nil || result.Text != "hello" || result.Status != "completed" {
		t.Fatalf("result=%+v err=%v", result, err)
	}
}

func TestScriptHTTPRedactsCredentialEchoBeforeInvokingScript(t *testing.T) {
	const key = "test-secret-token"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/raw" {
			w.Header().Set("Content-Type", "application/octet-stream")
			_, _ = w.Write([]byte("payload test-secret-token"))
			return
		}
		_, _ = w.Write([]byte("{\"message\":\"received test-secret-token\",\"nested\":{\"authorization\":\"Bearer test-secret-token\",\"safe\":\"ok\"}}"))
	}))
	defer server.Close()
	p := &AsyncMediaProvider{Definition: Definition{BaseURL: server.URL}, APIKey: key}
	response, err := p.scriptHTTP(context.Background(), map[string]any{"method": "GET", "path": "/result"})
	if err != nil {
		t.Fatal(err)
	}
	encoded, _ := json.Marshal(response)
	if strings.Contains(string(encoded), key) {
		t.Fatal("credential echo reached script")
	}
	if body := response["body"].(map[string]any); body["message"] != "received [redacted]" || body["nested"].(map[string]any)["authorization"] != nil {
		t.Fatalf("response was not sanitized: %s", encoded)
	}
	raw, err := p.scriptHTTP(context.Background(), map[string]any{"method": "GET", "path": "/raw"})
	if err != nil {
		t.Fatal(err)
	}
	decoded, err := base64.StdEncoding.DecodeString(raw["base64"].(string))
	if err != nil || strings.Contains(string(decoded), key) {
		t.Fatal("raw upstream response exposed credential")
	}
}

func TestScriptHTTPRejectsEscapesAndInvalidDescriptions(t *testing.T) {
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, _ *http.Request) {
		requests++
	}))
	defer server.Close()
	p := &AsyncMediaProvider{Definition: Definition{BaseURL: server.URL}}
	for _, request := range []map[string]any{
		{"method": "GET", "path": "https://other.example/job"},
		{"method": "GET", "path": "//other.example/job"},
		{"method": "GET", "path": "/%2e%2e/job"},
		{"method": "DELETE", "path": "/job"},
		{"method": "GET", "path": "/job", "body": map[string]any{}},
		{"method": "POST", "path": "/job"},
		{"method": "GET", "path": "/job", "headers": map[string]any{"Authorization": "evil"}},
	} {
		if _, err := p.scriptHTTP(context.Background(), request); err == nil {
			t.Fatalf("unsafe request accepted: %v", request)
		}
	}
	if requests != 0 {
		t.Fatalf("unsafe requests reached upstream: %d", requests)
	}
}

func TestScriptedImageReturnsSynchronousAsset(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("{\"image\":\"aW1hZ2U=\"}"))
	}))
	defer server.Close()
	source := "function submit(input) { return {method:'POST',path:'/draw',body:{prompt:input.prompt}} }\n" +
		"function parseSubmit(response) { return {status:'completed',assets:[{kind:'image',base64:response.body.image,mimeType:'image/png'}]} }"
	model := Model{ID: "art", Name: "Art", Kind: generation.KindImage, Protocol: ScriptedHTTP, Script: &ScriptConfig{Version: 1, Source: source}, Capabilities: &Capabilities{Output: []generation.Kind{generation.KindImage}}}
	d := Definition{SchemaVersion: 2, ID: "test", Name: "Test", BaseURL: server.URL, Enabled: true, Models: []Model{model}}
	p := &AsyncMediaProvider{Definition: d, Model: model, scriptCommand: scriptTestCommand()}
	result, err := p.Generate(context.Background(), generation.Request{Prompt: "draw"})
	if err != nil || result.Status != "completed" || len(result.Assets) != 1 || result.Assets[0].Base64 != "aW1hZ2U=" {
		t.Fatalf("result=%+v err=%v", result, err)
	}
}

func TestScriptParseRejectsCrossOriginAssetURL(t *testing.T) {
	model := Model{ID: "clip", Kind: generation.KindVideo, Protocol: ScriptedHTTP, Script: &ScriptConfig{Version: 1, Source: "function parseSubmit() { return {status:'completed', assets:[{kind:'video',url:'https://other.example/video.mp4'}]} }"}}
	p := &AsyncMediaProvider{Definition: Definition{BaseURL: "https://relay.example/v1"}, Model: model, scriptCommand: scriptTestCommand()}
	if _, err := p.scriptParse(context.Background(), "parseSubmit", map[string]any{}); err == nil {
		t.Fatal("script asset escaped the configured provider origin")
	}
	p.Model.Script.Source = "function parseSubmit() { return {status:'completed', assets:[{kind:'video',url:'https://relay.example/video.mp4'}]} }"
	if _, err := p.scriptParse(context.Background(), "parseSubmit", map[string]any{}); err != nil {
		t.Fatalf("same-origin asset rejected: %v", err)
	}
}
