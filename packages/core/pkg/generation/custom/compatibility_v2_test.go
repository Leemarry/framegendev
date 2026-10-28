package custom

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

func TestMigrationPreservesRouteIdentityAndAllOutputs(t *testing.T) {
	d := mediaDefinition(videoModel())
	old := d.RouteID(d.Models[0])
	migrated := d.Migrate()
	if err := migrated.Validate(); err != nil {
		t.Fatal(err)
	}
	if migrated.SchemaVersion != 2 || migrated.RouteID(migrated.Models[0]) != old {
		t.Fatal("legacy route lost")
	}
	m := migrated.Models[0]
	m.ProtocolOverride = "async-media"
	if migrated.RouteID(m) != old {
		t.Fatal("protocol alias changed route")
	}
	multi := decodeV2(t, `[{"id":"multi","name":"Multi","capabilities":{"input":["text","image","audio"],"output":["text","image","video"]}}]`)
	routes := multi.RuntimeModels()
	if len(routes) != 3 {
		t.Fatalf("outputs lost: %+v", routes)
	}
	ids := map[string]bool{}
	for _, m := range routes {
		id := multi.RouteID(m)
		if ids[id] {
			t.Fatal("route collision")
		}
		ids[id] = true
	}
}

func TestV1VisionSurvivesMigrationWithoutInventedZeroLimit(t *testing.T) {
	m := Model{ID: "vision", Name: "Vision", Kind: generation.KindText, Protocol: Chat, Vision: true}
	d := mediaDefinition(m)
	if !d.Route(m).SupportsReferenceURLs {
		t.Fatal("bad legacy fixture")
	}
	migrated := d.Migrate()
	if !migrated.Route(migrated.Models[0]).SupportsReferenceURLs {
		t.Fatal("migration disabled legacy vision")
	}
}

func TestV1VideoWithoutReferenceDeclarationDoesNotInventTextOnlyOrZeroLimit(t *testing.T) {
	m := Model{ID: "clip", Name: "Clip", Kind: generation.KindVideo, Protocol: Videos, Generation: true}
	migrated := mediaDefinition(m).Migrate()
	caps := migrated.Models[0].Capabilities
	if caps == nil || len(caps.Input) != 0 || caps.Params.MaxReferenceImages != nil {
		t.Fatalf("legacy video gained unsupported reference claims: %+v", caps)
	}
	if got := migrated.Route(migrated.Models[0]).ReferenceCapability; got != "unknown" {
		t.Fatalf("reference capability = %q, want unknown", got)
	}
}

func TestMultiOutputRoutingUsesStablePrimaryKind(t *testing.T) {
	d := decodeV2(t, `[{"id":"multi","name":"Multi","kind":"video","capabilities":{"output":["image","video"]}}]`)
	primary := d.RouteID(d.Models[0])
	routes := d.RuntimeModels()
	if len(routes) != 2 || routes[0].Kind != generation.KindImage || routes[1].Kind != generation.KindVideo {
		t.Fatalf("routes=%+v", routes)
	}
	if d.RouteID(routes[1]) != primary {
		t.Fatal("primary route changed when output order changed")
	}
	d.Models[0].Capabilities.Output = []generation.Kind{generation.KindVideo, generation.KindImage}
	reordered := d.RuntimeModels()
	if d.RouteID(reordered[0]) != primary || d.RouteID(reordered[1]) != d.RouteID(routes[0]) {
		t.Fatal("output reorder changed route identities")
	}
}

func TestMigrationKeepsGroupMappingsDeclarativeAcrossOutputs(t *testing.T) {
	d := decodeV2(t, `[{"id":"multi","capabilities":{"output":["text","image"]}}]`)
	d.ProtocolGroups["text"] = ProtocolGroup{Adapter: "openai-chat", RequestOverride: &Wire{SubmitPath: "/special-chat"}}
	migrated := d.Migrate()
	for _, m := range migrated.RuntimeModels() {
		if m.Kind == generation.KindImage && m.SubmitPath != "" {
			t.Fatalf("text mapping leaked to image: %+v", m)
		}
	}
	raw, _ := json.Marshal(migrated)
	var reread Definition
	if err := json.Unmarshal(raw, &reread); err != nil {
		t.Fatal(err)
	}
	for _, m := range reread.Migrate().RuntimeModels() {
		if m.Kind == generation.KindImage && m.SubmitPath != "" {
			t.Fatal("mapping leaked after save/reload")
		}
	}
}

func TestSynchronousOverridesAreExecuted(t *testing.T) {
	var received map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/custom/text" && r.URL.Path != "/custom/image" {
			t.Errorf("ignored endpoint override: %s", r.URL.Path)
		}
		_ = json.NewDecoder(r.Body).Decode(&received)
		if strings.Contains(r.URL.Path, "text") {
			_, _ = io.WriteString(w, `{"answer":{"text":"mapped"}}`)
		} else {
			_, _ = io.WriteString(w, `{"artifact":{"url":"https://example.com/image.png"}}`)
		}
	}))
	defer server.Close()
	for _, kind := range []string{"text", "image"} {
		d := decodeV2(t, `[{"id":"model","capabilities":{"output":["`+kind+`"]},"requestOverride":{"submitPath":"/custom/`+kind+`","modelField":"metadata.model"},"resultOverride":{"resultPaths":["`+map[string]string{"text": "answer.text", "image": "artifact.url"}[kind]+`"]}}]`)
		d.BaseURL = server.URL
		var err error
		if kind == "text" {
			_, err = (&TextProvider{Definition: d, Model: d.Models[0]}).Generate(context.Background(), textRequest())
		} else {
			_, err = (&ImageProvider{Definition: d, Model: d.Models[0]}).Generate(context.Background(), generation.Request{Prompt: "p"})
		}
		if err != nil {
			t.Fatal(err)
		}
		if digPath(received, "metadata.model") != "model" {
			t.Fatalf("field mapping ignored: %+v", received)
		}
	}
}

func TestTextProviderHonorsConfiguredAuthenticationAndProtocolGroup(t *testing.T) {
	for _, auth := range []*AuthConfig{{Type: "header", Header: "X-Relay-Key", Prefix: "Token "}, {Type: "none"}} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if auth.Type == "header" && r.Header.Get("X-Relay-Key") != "Token private" {
				t.Error("missing configured auth")
			}
			if r.Header.Get("Authorization") != "" {
				t.Error("unexpected bearer credential")
			}
			_, _ = io.WriteString(w, `{"choices":[{"message":{"content":"ok"}}]}`)
		}))
		d := decodeV2(t, `[{"id":"chat","name":"Chat","protocolGroup":"text","capabilities":{"output":["text"]}}]`)
		d.BaseURL = server.URL
		d.Auth = auth
		p := &TextProvider{Definition: d, Model: d.Models[0], APIKey: "private"}
		_, err := p.Generate(context.Background(), textRequest())
		server.Close()
		if err != nil {
			t.Fatal(err)
		}
	}
}

func TestUnknownImageParametersReachUpstream(t *testing.T) {
	var body map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&body)
		_, _ = io.WriteString(w, `{"data":[{"url":"https://assets.example/image.png"}]}`)
	}))
	defer server.Close()
	d := decodeV2(t, `[{"id":"image","name":"Image","capabilities":{"output":["image"],"unknown":true}}]`)
	d.BaseURL = server.URL
	p := &ImageProvider{Definition: d, Model: d.Models[0]}
	_, err := p.Generate(context.Background(), generation.Request{Prompt: "p", Params: map[string]any{"size": "2K", "quality": "custom-quality"}})
	if err != nil {
		t.Fatal(err)
	}
	if body["size"] != "2K" || body["quality"] != "custom-quality" {
		t.Fatalf("parameter loss: %+v", body)
	}
}

func TestImageDeclaredRatioAndResolutionReachUpstream(t *testing.T) {
	var body map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&body)
		_, _ = io.WriteString(w, `{"data":[{"url":"https://example.com/image.png"}]}`)
	}))
	defer server.Close()
	d := decodeV2(t, `[{"id":"image","capabilities":{"output":["image"],"params":{"ratios":["9:16"],"resolutions":["2K"]}}}]`)
	d.BaseURL = server.URL
	m := d.Normalize().Models[0]
	route := d.Route(m)
	found := map[string]bool{}
	for _, p := range route.Params {
		found[p.Name] = true
	}
	if !found["aspectRatio"] || !found["resolution"] {
		t.Fatal("image capability controls missing")
	}
	_, err := (&ImageProvider{Definition: d, Model: m}).Generate(context.Background(), generation.Request{Prompt: "p", Params: map[string]any{"aspectRatio": "9:16", "resolution": "2K"}})
	if err != nil || body["aspect_ratio"] != "9:16" || body["resolution"] != "2K" {
		t.Fatalf("body=%v err=%v", body, err)
	}
}

func TestImageReferenceLimitDoesNotDisableAudioReference(t *testing.T) {
	d := decodeV2(t, `[{"id":"video","capabilities":{"input":["image","audio"],"output":["video"],"params":{"maxReferenceImages":0}}}]`)
	p := &AsyncMediaProvider{Definition: d, Model: d.Models[0]}
	_, err := p.payload(generation.Request{Prompt: "p", ReferenceMedia: []generation.ReferenceMedia{{Kind: generation.KindAudio, URL: "https://example.com/audio.mp3"}}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = p.payload(generation.Request{Prompt: "p", ReferenceURLs: []string{"https://example.com/image.png"}}); err == nil {
		t.Fatal("ignored explicit image limit")
	}
}

func TestMediaRejectsInvalidDownloadAndBase64(t *testing.T) {
	for _, body := range []string{"<html>upstream error</html>", `{"base64":"invalid%%%"}`, `{"url":"data:text/html;base64,YQ=="}`} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.HasSuffix(r.URL.Path, "/content") {
				_, _ = io.WriteString(w, body)
			} else {
				_, _ = io.WriteString(w, `{"status":"completed"}`)
			}
		}))
		p := &AsyncMediaProvider{Definition: Definition{BaseURL: server.URL}, Model: videoModel()}
		_, err := p.Get(context.Background(), "x")
		server.Close()
		if err == nil {
			t.Fatalf("accepted invalid media %s", body)
		}
	}
}
