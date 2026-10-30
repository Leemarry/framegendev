package settings

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/custom"
)

func TestDiscoveryRedactsNestedCredentialsAndKnownKeyText(t *testing.T) {
	const key = "private-discovery-key"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"data":[{"id":"gpt-test","description":"token private-discovery-key","metadata":{"api_key":"other-private-key","upstream":{"authorization":"Bearer nested-secret"}}}]}`))
	}))
	defer server.Close()
	service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
	secret := key
	models, err := service.DiscoverCustomModels(context.Background(), CustomModelDiscovery{BaseURL: server.URL, APIKey: &secret})
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(models)
	for _, value := range []string{key, "other-private-key", "nested-secret"} {
		if strings.Contains(string(raw), value) {
			t.Fatalf("discovery leaked nested credential %q", value)
		}
	}
}

func TestImportRedactsSecretsBeforeValidatePersistListExport(t *testing.T) {
	const definition = `{"schemaVersion":1,"id":"redaction","name":"Redaction","baseURL":"https://example.com/v1","enabled":true,"apiKey":"private-import-key","description":"using private-import-key","metadata":{"api_key":"nested-secret","authorization":"Bearer nested-auth"},"models":[{"id":"model","name":"Model","kind":"text","protocol":"openai-completions","metadata":{"description":"using private-import-key"}}]}`
	parsed, err := ParseCustomProviderDefinition([]byte(definition))
	if err != nil {
		t.Fatal(err)
	}
	service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
	var input CustomProviderMutation
	if err := json.Unmarshal([]byte(`{"definition":`+definition+`,"apiKey":"replacement-key"}`), &input); err != nil {
		t.Fatal(err)
	}
	saved, err := service.SaveCustomProvider(context.Background(), "", input)
	if err != nil {
		t.Fatal(err)
	}
	listed, err := service.ListCustomProviders(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	exported, err := service.ExportCustomProvider(context.Background(), saved.Definition.ID)
	if err != nil {
		t.Fatal(err)
	}
	stored, _, err := service.appSettings.GetAppSetting(customProviderPrefix + saved.Definition.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, value := range []any{parsed, saved, listed, exported, stored} {
		raw, _ := json.Marshal(value)
		for _, secret := range []string{"private-import-key", "replacement-key", "nested-secret", "nested-auth"} {
			if strings.Contains(string(raw), secret) {
				t.Fatalf("credential leaked in import/list/export/persistence: %s", secret)
			}
		}
	}
}

func TestCustomProviderMetadataKeepsLargeIntegerPrecision(t *testing.T) {
	var input CustomProviderMutation
	raw := `{"definition":{"schemaVersion":1,"id":"precise","name":"Precise","baseURL":"https://example.com/v1","enabled":true,"metadata":{"largeInteger":9007199254740993},"models":[{"id":"model","name":"Model","kind":"text","protocol":"openai-completions","metadata":{"largeInteger":9007199254740993}}]}}`
	if err := json.Unmarshal([]byte(raw), &input); err != nil {
		t.Fatal(err)
	}
	service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
	item, err := service.SaveCustomProvider(context.Background(), "", input)
	if err != nil {
		t.Fatal(err)
	}
	exported, err := service.ExportCustomProvider(context.Background(), item.Definition.ID)
	if err != nil {
		t.Fatal(err)
	}
	result, err := json.Marshal(exported)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Count(string(result), "9007199254740993") != 2 {
		t.Fatalf("opaque metadata integer lost precision: %s", result)
	}
}

func TestCustomArtifactRejectsWrongMediaAndErrorBytes(t *testing.T) {
	tinyPNG, err := base64.StdEncoding.DecodeString("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lxoAAAAASUVORK5CYII=")
	if err != nil {
		t.Fatal(err)
	}
	for _, fixture := range []struct {
		name, mime string
		data       []byte
	}{{"html as base64", "video/mp4", []byte("<html>request failed</html>")}, {"image as video", "image/png", tinyPNG}} {
		t.Run(fixture.name, func(t *testing.T) {
			_, _, err := verifyCustomArtifact(context.Background(), custom.Definition{}, custom.Model{Kind: generation.KindVideo}, "", generation.Asset{Kind: generation.KindVideo, MIMEType: fixture.mime, Base64: base64.StdEncoding.EncodeToString(fixture.data)})
			if err == nil {
				t.Fatal("wrong media bytes passed artifact verification")
			}
		})
	}
}

func TestDiscoveryMetadataPriorityAndUnknownRetention(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("after_id") == "page-two" {
			_, _ = w.Write([]byte(`{"data":[{"id":"unclassified","custom_future":{"pricing":7}}]}`))
			return
		}
		_, _ = w.Write([]byte(`{"data":[{"id":"video-looking-name","category":"chat","capabilities":"image"},{"id":"mixed-model","capabilities":{"input":["text","image","audio"],"output":["image","video"],"operations":["generate","reference"]},"supported_endpoint_types":"video","supported_duration":"4, 6, 8","supported_ratios":"16:9,9:16","supported_resolutions":[720,1080],"future_field":{"tier":"x"}}],"has_more":true,"last_id":"page-two"}`))
	}))
	defer server.Close()
	service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
	key := "test-key"
	models, err := service.DiscoverCustomModels(context.Background(), CustomModelDiscovery{BaseURL: server.URL, APIKey: &key})
	if err != nil {
		t.Fatal(err)
	}
	if len(models) != 3 {
		t.Fatalf("want all pages and unknown models, got %+v", models)
	}
	// 这个用例验证的是「显式元数据优先于名字兜底」：capabilities 声明 image 时，
	// 名字里的 video 字样不得把它改判成 video；category 的 "chat" 只说明协议，
	// 不构成文本结论。真实聚合网关正是这样标模型的。
	if models[0].Kind != "image" || models[1].Kind != "image" {
		t.Fatalf("explicit metadata priority lost: %+v", models)
	}
	raw, _ := json.Marshal(models)
	var result []map[string]any
	_ = json.Unmarshal(raw, &result)
	caps, _ := result[1]["capabilities"].(map[string]any)
	if len(caps["input"].([]any)) != 3 || len(caps["output"].([]any)) != 2 {
		t.Fatalf("multimodal capabilities lost: %s", raw)
	}
	metadata, _ := result[2]["metadata"].(map[string]any)
	if metadata["custom_future"] == nil {
		t.Fatalf("unknown metadata lost: %s", raw)
	}
	if result[2]["kind"] != "unknown" {
		t.Fatalf("unclassified model invented an output modality: %s", raw)
	}
	if len(models[1].Durations) != 3 || len(models[1].Resolutions) != 2 {
		t.Fatalf("flexible parameters lost: %s", raw)
	}
}

func TestCustomProviderTestWaitsForArtifact(t *testing.T) {
	for _, scenario := range []struct {
		name, status           string
		badContent, wantPassed bool
	}{
		{name: "completed artifact", status: "completed", wantPassed: true},
		{name: "render failure", status: "failed"},
		{name: "broken artifact", status: "completed", badContent: true},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			var polls, downloads atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/videos":
					_, _ = w.Write([]byte(`{"id":"task-1","status":"queued"}`))
				case "/videos/task-1":
					polls.Add(1)
					_, _ = w.Write([]byte(`{"id":"task-1","status":"` + scenario.status + `"}`))
				case "/videos/task-1/content":
					downloads.Add(1)
					if scenario.badContent {
						w.Header().Set("Content-Type", "application/json")
						_, _ = w.Write([]byte(`{"error":"not ready"}`))
					} else {
						w.Header().Set("Content-Type", "video/mp4")
						_, _ = w.Write(testVideoArtifactBytes)
					}
				default:
					http.NotFound(w, r)
				}
			}))
			defer server.Close()
			service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
			d := customDefinition()
			d.BaseURL = server.URL
			d.Models = []custom.Model{{ID: "video", Name: "Video", Kind: generation.KindVideo, Protocol: custom.Videos, Generation: true}}
			key := "private-key"
			item, err := service.SaveCustomProvider(context.Background(), "", CustomProviderMutation{Definition: d, APIKey: &key})
			if err != nil {
				t.Fatal(err)
			}
			result, err := service.TestCustomProvider(context.Background(), d.ID, CustomProviderTestRequest{Revision: item.Revision, ModelID: "video", Protocol: custom.Videos, Operation: "generate", Prompt: "test"})
			if err != nil {
				t.Fatal(err)
			}
			if polls.Load() == 0 || result.Passed != scenario.wantPassed {
				t.Fatalf("submission is not proof: polls=%d result=%+v", polls.Load(), result)
			}
			if scenario.wantPassed && downloads.Load() == 0 {
				t.Fatal("artifact was never fetched")
			}
		})
	}
}

func TestCustomProviderTestCancellationCannotPass(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"id":"task-1","status":"running"}`))
	}))
	defer server.Close()
	service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
	d := customDefinition()
	d.BaseURL = server.URL
	d.Models = []custom.Model{{ID: "video", Name: "Video", Kind: generation.KindVideo, Protocol: custom.Videos, Generation: true}}
	key := "private-key"
	item, err := service.SaveCustomProvider(context.Background(), "", CustomProviderMutation{Definition: d, APIKey: &key})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	result, err := service.TestCustomProvider(ctx, d.ID, CustomProviderTestRequest{Revision: item.Revision, ModelID: "video", Protocol: custom.Videos, Operation: "generate", Prompt: "test"})
	if err != nil || result.Passed || !result.Pending || result.TaskID == "" {
		t.Fatalf("cancelled test must preserve accepted task without passing: result=%+v error=%v", result, err)
	}
}

func TestCustomProviderTestDownloadsReturnedURL(t *testing.T) {
	for _, status := range []int{200, 404} {
		t.Run(strconv.Itoa(status), func(t *testing.T) {
			var downloads atomic.Int32
			var address string
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path == "/artifact" {
					downloads.Add(1)
					w.Header().Set("Content-Type", "video/mp4")
					w.WriteHeader(status)
					_, _ = w.Write(testVideoArtifactBytes)
					return
				}
				_, _ = w.Write([]byte(`{"status":"completed","url":"` + address + `/artifact"}`))
			}))
			defer server.Close()
			address = server.URL
			service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
			definition := customDefinition()
			definition.BaseURL = address
			definition.Models = []custom.Model{{ID: "video", Name: "Video", Kind: generation.KindVideo, Protocol: custom.Videos, Generation: true}}
			key := "secret"
			item, err := service.SaveCustomProvider(context.Background(), "", CustomProviderMutation{Definition: definition, APIKey: &key})
			if err != nil {
				t.Fatal(err)
			}
			result, err := service.TestCustomProvider(context.Background(), definition.ID, CustomProviderTestRequest{Revision: item.Revision, ModelID: "video", Protocol: custom.Videos, Operation: "generate", Prompt: "test"})
			if err != nil {
				t.Fatal(err)
			}
			if downloads.Load() != 1 || result.Passed != (status == 200) {
				t.Fatalf("URL response was not verified: downloads=%d result=%+v", downloads.Load(), result)
			}
		})
	}
}

func TestDiscoveryCategoryBeatsVideoNameAndCapabilities(t *testing.T) {
	// category 明确写 video/image/audio 时，它是产物类型，优先于名字与分组。
	// 但 "chat"/"text" 只是调用协议，不能压过 capabilities 里的真实产物类型——
	// 聚合网关把出图出片模型都挂 chat 接口又标 capabilities:["image"]。
	if got := classifyDiscoveredKind("kling-video", "chat", []string{"video"}, []string{"image"}, "audio"); got != generation.KindVideo {
		t.Fatalf("capabilities must beat the ambiguous chat category, got %s", got)
	}
	if got := classifyDiscoveredKind("model", "", []string{"audio"}, []string{"video"}, "image"); got != generation.KindAudio {
		t.Fatalf("capabilities must beat endpoint and group, got %s", got)
	}
	// 显式 media 类别仍压倒名字与能力。
	if got := classifyDiscoveredKind("kling-video", "image", []string{"video"}, nil, ""); got != generation.KindImage {
		t.Fatalf("explicit category must beat name and capabilities, got %s", got)
	}
}

func TestDiscoveryMissingInputsAndOperationsRemainOpen(t *testing.T) {
	for _, category := range []string{"video", "image"} {
		model := discoveredModel(map[string]any{"id": "some-model", "category": category}, custom.Chat)
		if len(model.Capabilities.Input) != 0 || len(model.Capabilities.Operations) != 0 {
			t.Fatalf("absence became a restrictive declaration: %+v", model.Capabilities)
		}
		definition := custom.Definition{SchemaVersion: 2, ID: "metadata", Name: "Metadata", BaseURL: "https://example.com/v1", Enabled: true, ProtocolGroups: custom.DefaultProtocolGroups(), Models: []custom.Model{model}}
		if !definition.Route(model).SupportsReferenceURLs {
			t.Fatal("undeclared input capability suppressed references")
		}
	}
	for _, id := range []string{"gpt-5", "claude-sonnet", "deepseek-v3", "qwen-plus", "llama-4"} {
		if model := discoveredModel(map[string]any{"id": id}, custom.Chat); model.Kind != "text" {
			t.Fatalf("text fallback not recognized: %s (%s)", id, model.Kind)
		}
	}
}

func TestDiscoveryUsesSavedProviderAuthentication(t *testing.T) {
	for _, auth := range []custom.AuthConfig{{Type: "header", Header: "X-Relay-Key", Prefix: "Token "}, {Type: "none"}} {
		t.Run(auth.Type, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Header.Get("Authorization") != "" {
					t.Error("unexpected bearer auth")
				}
				if auth.Type == "header" && r.Header.Get("X-Relay-Key") != "Token test-key" {
					w.WriteHeader(http.StatusUnauthorized)
					return
				}
				_, _ = w.Write([]byte(`{"data":[{"id":"text-model","category":"text"}]}`))
			}))
			defer server.Close()
			service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
			definition := customDefinition()
			definition.BaseURL = server.URL
			definition.Auth = &auth
			key := "test-key"
			if auth.Type == "none" {
				key = ""
			}
			item, err := service.SaveCustomProvider(context.Background(), "", CustomProviderMutation{Definition: definition, APIKey: &key})
			if err != nil {
				t.Fatal(err)
			}
			models, err := service.DiscoverCustomModels(context.Background(), CustomModelDiscovery{ProviderID: definition.ID, Revision: item.Revision, BaseURL: definition.BaseURL})
			if err != nil || len(models) != 1 {
				t.Fatalf("saved auth ignored: models=%+v err=%v", models, err)
			}
		})
	}
}

func TestDiscoveryUnknownModelCanBeSavedWithoutInventedProtocol(t *testing.T) {
	service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
	model := discoveredModel(map[string]any{"id": "new-unclassified-model", "future": true}, custom.Chat)
	definition := custom.Definition{SchemaVersion: 2, ID: "unknown", Name: "Unknown", BaseURL: "https://example.com/v1", Enabled: true, ProtocolGroups: custom.DefaultProtocolGroups(), Models: []custom.Model{model}}
	item, err := service.SaveCustomProvider(context.Background(), "", CustomProviderMutation{Definition: definition})
	if err != nil {
		t.Fatal(err)
	}
	if len(item.Definition.Models) != 1 || item.Definition.Models[0].Kind != "unknown" {
		t.Fatal("unknown model was discarded")
	}
	_, err = service.TestCustomProvider(context.Background(), item.Definition.ID, CustomProviderTestRequest{Revision: item.Revision, ModelID: model.ID, Operation: "generate"})
	if err == nil || !strings.Contains(err.Error(), "输出类型未知") {
		t.Fatalf("unknown output should explain required declaration: %v", err)
	}
}

func TestCustomProviderRetainsEveryModelTestAfterUpdate(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"OK"}}]}`))
	}))
	defer server.Close()
	service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
	definition := customDefinition()
	definition.BaseURL = server.URL
	key := "secret"
	item, err := service.SaveCustomProvider(context.Background(), "", CustomProviderMutation{Definition: definition, APIKey: &key})
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 21; i++ {
		if _, err := service.TestCustomProvider(context.Background(), definition.ID, CustomProviderTestRequest{Revision: item.Revision, ModelID: definition.Models[0].ID, Protocol: custom.Chat, Operation: "text"}); err != nil {
			t.Fatal(err)
		}
	}
	definition.Name = "Updated"
	updated, err := service.SaveCustomProvider(context.Background(), definition.ID, CustomProviderMutation{Definition: definition, Revision: item.Revision})
	if err != nil {
		t.Fatal(err)
	}
	if len(updated.Tests) != 21 {
		t.Fatalf("historical test evidence was deleted: %d", len(updated.Tests))
	}
}

func TestCustomProviderImportExtractsKeyAndKeepsRouteIdentity(t *testing.T) {
	service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
	var input CustomProviderMutation
	err := json.Unmarshal([]byte(`{"definition":{"schemaVersion":1,"id":"imported","name":"Imported","baseURL":"https://example.com/v1","enabled":true,"apiKey":"private-import-key","future_setting":{"tier":1},"models":[{"id":"test","name":"Test","kind":"text","protocol":"openai-completions"}]}}`), &input)
	if err != nil {
		t.Fatal(err)
	}
	if input.APIKey == nil || *input.APIKey != "private-import-key" {
		t.Fatal("transient imported credential was discarded")
	}
	legacyID := input.Definition.RouteID(input.Definition.Models[0])
	item, err := service.SaveCustomProvider(context.Background(), "", input)
	if err != nil {
		t.Fatal(err)
	}
	if !item.Configured || item.Definition.SchemaVersion != 2 {
		t.Fatalf("definition not migrated: %+v", item)
	}
	raw, _, err := service.appSettings.GetAppSetting(customProviderPrefix + item.Definition.ID)
	if err != nil || strings.Contains(raw, "private-import-key") || !strings.Contains(raw, "future_setting") {
		t.Fatal("portable state leaked key or lost future metadata")
	}
	item.Definition.Models[0].Protocol = custom.Responses
	item.Definition.Models[0].ProtocolOverride = custom.Responses
	item.Definition.Models[0].RouteID = ""
	updated, err := service.SaveCustomProvider(context.Background(), item.Definition.ID, CustomProviderMutation{Definition: item.Definition, Revision: item.Revision})
	if err != nil {
		t.Fatal(err)
	}
	if updated.Definition.RouteID(updated.Definition.Models[0]) != legacyID {
		t.Fatal("protocol edit orphaned existing route")
	}
	_, model, key, err := service.ResolveCustomRoute(context.Background(), legacyID)
	if err != nil || model.Protocol != custom.Responses || key != "private-import-key" {
		t.Fatalf("legacy route or key lost: protocol=%s error=%v", model.Protocol, err)
	}
}

func TestCustomProviderImportPlaceholderDoesNotReplaceCredential(t *testing.T) {
	for _, placeholder := range []string{"YOUR_API_KEY", "<your-api-key>", "********", "••••••••", "", "${API_KEY}"} {
		body := `{"definition":{"apiKey":` + strconv.Quote(placeholder) + `}}`
		var input CustomProviderMutation
		if err := json.Unmarshal([]byte(body), &input); err != nil {
			t.Fatal(err)
		}
		if input.APIKey != nil {
			t.Fatalf("placeholder became a credential: %q", placeholder)
		}
	}
}

func TestCustomProviderReimportPlaceholderPreservesStoredKey(t *testing.T) {
	service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
	definition := customDefinition()
	key := "private-original-key"
	item, err := service.SaveCustomProvider(context.Background(), "", CustomProviderMutation{Definition: definition, APIKey: &key})
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(item.Definition)
	var imported map[string]json.RawMessage
	_ = json.Unmarshal(raw, &imported)
	imported["apiKey"] = json.RawMessage(`"${API_KEY}"`)
	body, _ := json.Marshal(map[string]any{"definition": imported, "revision": item.Revision})
	var mutation CustomProviderMutation
	if err := json.Unmarshal(body, &mutation); err != nil {
		t.Fatal(err)
	}
	saved, err := service.SaveCustomProvider(context.Background(), definition.ID, mutation)
	if err != nil {
		t.Fatal(err)
	}
	_, _, actual, err := service.ResolveCustomRoute(context.Background(), saved.Definition.RouteID(saved.Definition.Models[0]))
	if err != nil || actual != key {
		t.Fatalf("placeholder replaced stored credential: %v", err)
	}
}

func TestCustomProviderOutputReorderingKeepsPrimaryRouteKind(t *testing.T) {
	service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
	definition := customDefinition()
	definition.Models = []custom.Model{{ID: "multimodal", Name: "Multi", Kind: generation.KindImage, Protocol: custom.Images, Generation: true}}
	item, err := service.SaveCustomProvider(context.Background(), "", CustomProviderMutation{Definition: definition})
	if err != nil {
		t.Fatal(err)
	}
	primary := item.Definition.RouteID(item.Definition.Models[0])
	item.Definition.Models[0].Kind = ""
	item.Definition.Models[0].Capabilities.Output = []generation.Kind{generation.KindVideo, generation.KindImage}
	updated, err := service.SaveCustomProvider(context.Background(), definition.ID, CustomProviderMutation{Definition: item.Definition, Revision: item.Revision})
	if err != nil {
		t.Fatal(err)
	}
	for _, model := range updated.Definition.RuntimeModels() {
		if updated.Definition.RouteID(model) == primary && model.Kind == generation.KindImage {
			return
		}
	}
	t.Fatal("reordered outputs changed the existing route modality")
}

var testVideoArtifactBytes = []byte{0, 0, 0, 24, 'f', 't', 'y', 'p', 'm', 'p', '4', '2', 0, 0, 0, 0, 'm', 'p', '4', '2', 'i', 's', 'o', 'm'}
