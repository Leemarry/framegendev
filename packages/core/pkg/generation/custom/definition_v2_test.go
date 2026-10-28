package custom

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

func decodeV2(t *testing.T, models string) Definition {
	t.Helper()
	var d Definition
	raw := `{"schemaVersion":2,"id":"relay","name":"Relay","baseURL":"https://example.com/v1","enabled":true,"protocolGroups":{"text":{"adapter":"openai-chat"},"video":{"adapter":"async-media","requestOverride":{"submitPath":"/jobs","ratioField":"ratio"},"resultOverride":{"taskIDPaths":["job.id"],"resultPaths":["job.url"]}}},"models":` + models + `}`
	if err := json.Unmarshal([]byte(raw), &d); err != nil {
		t.Fatal(err)
	}
	return d
}

func TestV2AdapterInheritanceAndPartialOverrides(t *testing.T) {
	d := decodeV2(t, `[{"id":"clip","name":"Clip","protocolGroup":"video","capabilities":{"input":["text","image"],"output":["video"],"operations":["generate","firstFrame","lastFrame"]},"requestOverride":{"ratioField":"aspect"},"resultOverride":{"base64Paths":["job.bytes"]}}]`)
	if err := d.Validate(); err != nil {
		t.Fatal(err)
	}
	m := d.Normalize().Models[0]
	if m.Protocol != Videos || m.Kind != generation.KindVideo || m.Vision {
		t.Fatalf("model = %+v", m)
	}
	if m.SubmitPath != "/jobs" || m.wire().RatioField != "aspect" || len(m.wire().ResultPaths) != 1 || len(m.wire().Base64Paths) != 1 {
		t.Fatalf("override lost: %+v / %+v", m, m.Wire)
	}
}

func TestV2TextDefaultsAndAnthropicOverride(t *testing.T) {
	for _, protocol := range []string{"", "anthropic-messages", "openai-responses"} {
		d := decodeV2(t, `[{"id":"chat","name":"Chat","capabilities":{"input":["text","image","audio"],"output":["text"],"operations":["generate"]},"protocolOverride":"`+protocol+`"}]`)
		if err := d.Validate(); err != nil {
			t.Fatal(err)
		}
		m := d.Normalize().Models[0]
		want := protocol
		if want == "" {
			want = Chat
		}
		if m.Protocol != want || !m.Vision || m.Generation {
			t.Fatalf("text = %+v", m)
		}
	}
}

func TestV2UnknownCapabilitiesDoNotBlockParamsOrReferences(t *testing.T) {
	d := decodeV2(t, `[{"id":"clip","name":"Clip","capabilities":{"output":["video"],"unknown":true}}]`)
	m := d.Normalize().Models[0]
	route := d.Route(m)
	if !route.SupportsReferenceURLs {
		t.Fatal("unknown reference capability was disabled")
	}
	if len(route.Params) < 4 {
		t.Fatalf("missing generic controls: %+v", route.Params)
	}
	p := &AsyncMediaProvider{Definition: d, Model: m}
	payload, err := p.payload(generation.Request{Prompt: "test", ReferenceURLs: []string{"https://example.com/image.png"}, Params: map[string]any{"duration": "17", "resolution": "2K", "quality": "ultra"}})
	if err != nil {
		t.Fatal(err)
	}
	if payload["resolution"] != "2K" || payload["quality"] != "ultra" {
		t.Fatalf("lost parameters: %+v", payload)
	}
}

func TestModelWithoutCapabilityDeclarationIsUnknown(t *testing.T) {
	d := decodeV2(t, `[{"id":"clip","name":"Clip","kind":"video"}]`)
	route := d.Route(d.Normalize().Models[0])
	if route.ReferenceCapability != "unknown" {
		t.Fatalf("reference capability = %q, want unknown", route.ReferenceCapability)
	}
}

func TestDefinitionPreservesUnknownMetadataAndStripsKey(t *testing.T) {
	var d Definition
	raw := `{"schemaVersion":1,"id":"old","name":"Old","baseURL":"https://example.com","enabled":true,"apiKey":"secret-value","future":{"flag":true},"models":[{"id":"chat","name":"Chat","kind":"text","protocol":"openai-completions","upstream":{"nested":[1,2]},"apiKey":"nested-secret"}]}`
	if err := json.Unmarshal([]byte(raw), &d); err != nil {
		t.Fatal(err)
	}
	encoded, err := json.Marshal(d)
	if err != nil {
		t.Fatal(err)
	}
	text := string(encoded)
	if !strings.Contains(text, `"future":{"flag":true}`) || !strings.Contains(text, `"upstream":{"nested":[1,2]}`) {
		t.Fatalf("unknown metadata lost: %s", text)
	}
	if strings.Contains(text, "secret") || strings.Contains(text, "apiKey") {
		t.Fatal("credential leaked")
	}
}

func TestNestedOpaqueMetadataNeverPersistsCredentials(t *testing.T) {
	var d Definition
	raw := `{"schemaVersion":2,"id":"safe","name":"Safe","baseURL":"https://example.com","future":{"auth":{"secret":"private-a"},"useful":42},"models":[{"id":"model","metadata":{"api_key":"private-b","upstream":{"authorization":"Bearer private-c"},"context_length":10000000000000001},"capabilities":{"output":["text"]}}]}`
	if err := json.Unmarshal([]byte(raw), &d); err != nil {
		t.Fatal(err)
	}
	encoded, err := json.Marshal(d)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(encoded), "private-") {
		t.Fatalf("nested credential persisted: %s", encoded)
	}
	if !strings.Contains(string(encoded), "10000000000000001") || !strings.Contains(string(encoded), `"useful":42`) {
		t.Fatalf("non-secret metadata lost: %s", encoded)
	}
}

func TestV2RejectsExecutableOrUnsafeMapping(t *testing.T) {
	for _, override := range []string{
		`{"script":"fetch(secret)"}`,
		`{"submitPath":"//other.example/steal"}`,
		`{"promptField":"__proto__.x"}`,
		`{"statusValues":{"ok":"anything"}}`,
	} {
		var d Definition
		raw := `{"schemaVersion":2,"id":"relay","name":"Relay","baseURL":"https://example.com","models":[{"id":"clip","name":"Clip","capabilities":{"output":["video"]},"requestOverride":` + override + `}]}`
		err := json.Unmarshal([]byte(raw), &d)
		if err == nil {
			err = d.Validate()
		}
		if err == nil {
			t.Fatalf("accepted unsafe override %s", override)
		}
	}
}
