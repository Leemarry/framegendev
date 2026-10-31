package custom

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

// comfyWorkflow is a two-node shape the placeholder rules are checked against:
// numbers stand on their own, text sits between the quotes the author wrote.
const comfyWorkflow = `{"3":{"class_type":"KSampler","inputs":{"seed":{{seed}},"steps":20}},` +
	`"5":{"class_type":"EmptyLatentImage","inputs":{"width":{{width}},"height":{{height}}}},` +
	`"8":{"class_type":"EmptyLatentVideo","inputs":{"length":{{length}}}},` +
	`"6":{"class_type":"CLIPTextEncode","inputs":{"text":"{{prompt}}"}},` +
	`"7":{"class_type":"CLIPTextEncode","inputs":{"text":"{{negative_prompt}}"}}}`

// comfyImageWorkflow declares a first-frame input, which is what an image-to-video
// graph looks like.
const comfyImageWorkflow = `{"1":{"class_type":"LoadImage","inputs":{"image":"{{image}}"}},` +
	`"6":{"class_type":"CLIPTextEncode","inputs":{"text":"{{prompt}}"}}}`

// comfyFrameWorkflow wires two LoadImage nodes into named frame inputs, so the same
// model can run as text-to-video, first-frame or first/last-frame.
const comfyFrameWorkflow = `{"1":{"class_type":"LoadImage","inputs":{"image":"{{image_1}}"}},` +
	`"2":{"class_type":"LoadImage","inputs":{"image":"{{image_2}}"}},` +
	`"5":{"class_type":"MiniMaxH3ImageToVideo","inputs":{"prompt":"{{prompt}}",` +
	`"first_frame":["1",0],"last_frame":["2",0]}}}`

// comfyModel mirrors what a real local video model ships with: the picker offers the
// declared durations and resolutions, and the two tables turn them into the workflow's
// numbers. Nothing here is H3-specific code.
func comfyModel() Model {
	return Model{
		ID: "minimax-h3", Name: "MiniMax H3", Kind: generation.KindVideo, Protocol: ComfyUI,
		Generation: true, MaxReferenceImages: 1, Workflow: comfyWorkflow,
		Durations: []string{"4", "5"}, Resolutions: []string{"0.2MP"}, Ratios: []string{"16:9"},
		FrameGrid: &FrameGrid{FPS: 24, Step: 17, Offset: 5},
		Pixels:    Pixels{"0.2MP": {"16:9": {608, 352}}},
	}
}

func comfyImageModel() Model {
	return Model{
		ID: "minimax-h3-i2v", Name: "MiniMax H3 I2V", Kind: generation.KindVideo, Protocol: ComfyUI,
		Generation: true, MaxReferenceImages: 1, Workflow: comfyImageWorkflow,
	}
}

func comfyDefinition(baseURL string, model Model) Definition {
	return Definition{SchemaVersion: 1, ID: "local", Name: "Local ComfyUI", BaseURL: baseURL, Enabled: true, Models: []Model{model}}
}

func TestComfyUIValidation(t *testing.T) {
	for _, test := range []struct {
		name   string
		mutate func(*Model)
		want   string
	}{
		{"valid", func(*Model) {}, ""},
		{"audio kind", func(m *Model) { m.Kind = generation.KindAudio }, "只支持文生图片或文生视频"},
		{"text kind", func(m *Model) { m.Kind = generation.KindText }, "只支持文生图片或文生视频"},
		{"generation off", func(m *Model) { m.Generation = false }, "只支持文生图片或文生视频"},
		{"streaming", func(m *Model) { m.Streaming = true }, "只支持文生图片或文生视频"},
		{"editing", func(m *Model) { m.Editing = true }, "只支持文生图片或文生视频"},
		{"references too many", func(m *Model) { m.MaxReferenceImages = 31 }, "参考素材数量需在 0 至 30 之间"},
		{"references negative", func(m *Model) { m.MaxReferenceImages = -1 }, "参考素材数量需在 0 至 30 之间"},
		{"workflow missing", func(m *Model) { m.Workflow = "  " }, "需要粘贴 API 格式的工作流"},
		{"workflow not json", func(m *Model) { m.Workflow = "not json" }, "不是有效的 API 格式 JSON"},
		{"workflow empty object", func(m *Model) { m.Workflow = "{}" }, "工作流不能为空"},
		{"workflow with BOM", func(m *Model) { m.Workflow = "\ufeff" + comfyWorkflow }, ""},
	} {
		t.Run(test.name, func(t *testing.T) {
			model := comfyModel()
			test.mutate(&model)
			if got := comfyUIProblem(model); !strings.Contains(got, test.want) {
				t.Fatalf("problem = %q, want substring %q", got, test.want)
			}
		})
	}

	// The protocol must reach the shared validator, not only the local helper.
	definition := comfyDefinition("http://127.0.0.1:8188", comfyModel())
	if err := definition.Validate(); err != nil {
		t.Fatalf("validate = %v, want nil", err)
	}
	broken := comfyDefinition("http://127.0.0.1:8188", comfyModel())
	broken.Models[0].Workflow = ""
	if err := broken.Validate(); err == nil {
		t.Fatal("validate accepted a model without a workflow")
	}
}

func TestComfyUIRouteShape(t *testing.T) {
	definition := comfyDefinition("http://127.0.0.1:8188", comfyModel())
	route := definition.Route(definition.Models[0])
	if !route.Async {
		t.Fatal("ComfyUI route must be async: it returns a prompt id, not an asset")
	}
	if len(route.AuthKeys) != 0 {
		t.Fatalf("auth keys = %v, want none: a local instance authenticates nothing", route.AuthKeys)
	}
	if !route.SupportsReferenceURLs || route.MaxReferenceURLs != 1 {
		t.Fatalf("references = %v/%d, want true/1", route.SupportsReferenceURLs, route.MaxReferenceURLs)
	}
	want := []string{"duration", "aspectRatio", "resolution", "seed"}
	wantTypes := []string{"select", "select", "select", "number"}
	if len(route.Params) != len(want) {
		t.Fatalf("params = %v, want %v", route.Params, want)
	}
	for index, name := range want {
		if route.Params[index].Name != name || route.Params[index].Type != wantTypes[index] {
			t.Fatalf("param %d = %#v, want %s %q", index, route.Params[index], wantTypes[index], name)
		}
	}
	// The declaration, not the protocol, decides what the picker offers.
	if options := route.Params[0].Options; len(options) != 2 || options[1].Value != "5" {
		t.Fatalf("duration options = %v, want the declared 4 and 5 seconds", options)
	}
	if definition.NeedsAPIKey() {
		t.Fatal("ComfyUI definition must not require a credential")
	}
	mixed := definition
	mixed.Models = append([]Model{comfyModel()}, Model{ID: "chat", Protocol: Chat})
	if !mixed.NeedsAPIKey() {
		t.Fatal("a definition with a non-ComfyUI model still needs a credential")
	}
}

func TestComfyUIGenerateSubstitutesPlaceholders(t *testing.T) {
	var submitted map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != comfyPromptPath {
			t.Errorf("path = %q, want %q", r.URL.Path, comfyPromptPath)
		}
		if got := r.Header.Get("Authorization"); got != "" {
			t.Errorf("authorization = %q, want none", got)
		}
		raw, _ := io.ReadAll(r.Body)
		if err := json.Unmarshal(raw, &submitted); err != nil {
			t.Errorf("body is not JSON: %v", err)
		}
		_, _ = w.Write([]byte(`{"prompt_id":"task-9","number":1,"node_errors":{}}`))
	}))
	defer server.Close()

	definition := comfyDefinition(server.URL, comfyModel())
	provider := &ComfyUIProvider{Definition: definition, Model: definition.Models[0]}
	response, err := provider.Generate(context.Background(), generation.Request{
		Prompt:  `a "quoted" prompt`,
		RouteID: definition.RouteID(definition.Models[0]),
		Params: map[string]any{
			"duration": "4", "resolution": "0.2MP", "aspectRatio": "16:9",
			"seed": "42", "negativePrompt": "blurry",
		},
	})
	if err != nil {
		t.Fatalf("generate = %v", err)
	}
	if response.Status != "submitted" {
		t.Fatalf("status = %q, want submitted", response.Status)
	}
	if !strings.Contains(response.ID, ":task-9") {
		t.Fatalf("id = %q, want a joined task id", response.ID)
	}

	workflow, ok := submitted["prompt"].(map[string]any)
	if !ok {
		t.Fatalf("prompt payload = %#v, want a workflow object", submitted["prompt"])
	}
	if text := comfyNodeInput(workflow, "6", "text"); text != `a "quoted" prompt` {
		t.Fatalf("prompt node = %q, want the raw prompt", text)
	}
	if text := comfyNodeInput(workflow, "7", "text"); text != "blurry" {
		t.Fatalf("negative node = %q, want blurry", text)
	}
	if seed := comfyNodeInput(workflow, "3", "seed"); seed != "42" {
		t.Fatalf("seed = %#v, want 42 as a number", seed)
	}
	if width := comfyNodeInput(workflow, "5", "width"); width != "608" {
		t.Fatalf("width = %#v, want 608 from the declared pixel table", width)
	}
	if height := comfyNodeInput(workflow, "5", "height"); height != "352" {
		t.Fatalf("height = %#v, want 352 from the declared pixel table", height)
	}
	// 4 seconds on a 24 fps, 17k+5 grid is 107 frames.
	if length := comfyNodeInput(workflow, "8", "length"); length != "107" {
		t.Fatalf("length = %#v, want 107 from the declared frame grid", length)
	}
}

func TestComfyUIGenerateUploadsReference(t *testing.T) {
	uploaded := false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case comfyUploadPath:
			file, header, err := r.FormFile("image")
			if err != nil {
				t.Errorf("form file = %v", err)
				_, _ = w.Write([]byte(`{}`))
				return
			}
			defer file.Close()
			data, _ := io.ReadAll(file)
			if string(data) != "reference-bytes" {
				t.Errorf("uploaded %q, want the reference bytes", data)
			}
			if !strings.HasSuffix(header.Filename, ".png") {
				t.Errorf("filename = %q, want a png extension", header.Filename)
			}
			uploaded = true
			_, _ = w.Write([]byte(`{"name":"framegendev-1.png","subfolder":"refs","type":"input"}`))
		case comfyPromptPath:
			raw, _ := io.ReadAll(r.Body)
			if !strings.Contains(string(raw), `"refs/framegendev-1.png"`) {
				t.Errorf("workflow did not receive the uploaded name: %s", raw)
			}
			_, _ = w.Write([]byte(`{"prompt_id":"task-1","node_errors":{}}`))
		default:
			t.Errorf("unexpected path %q", r.URL.Path)
		}
	}))
	defer server.Close()

	definition := comfyDefinition(server.URL, comfyImageModel())
	provider := &ComfyUIProvider{Definition: definition, Model: definition.Models[0]}
	reference := "data:image/png;base64," + base64.StdEncoding.EncodeToString([]byte("reference-bytes"))
	response, err := provider.Generate(context.Background(), generation.Request{Prompt: "animate", ReferenceURLs: []string{reference}})
	if err != nil {
		t.Fatalf("generate = %v", err)
	}
	if response.Status != "submitted" || !uploaded {
		t.Fatalf("response = %#v, uploaded = %v", response, uploaded)
	}
}

// TestComfyUIBindsOptionalFrameInputs is the reason one model entry can serve three
// modes: an image slot nobody filled is removed together with the node that held it,
// so the graph degrades to text-to-video instead of failing.
func TestComfyUIBindsOptionalFrameInputs(t *testing.T) {
	for _, test := range []struct {
		name       string
		references int
		wantNodes  []string
		wantFrames map[string]string
	}{
		{"text to video drops both frames", 0, []string{"5"}, map[string]string{}},
		{"one reference keeps the first frame", 1, []string{"1", "5"}, map[string]string{"first_frame": "1"}},
		{"two references keep both frames", 2, []string{"1", "2", "5"}, map[string]string{"first_frame": "1", "last_frame": "2"}},
	} {
		t.Run(test.name, func(t *testing.T) {
			var submitted map[string]any
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case comfyUploadPath:
					_, _ = w.Write([]byte(`{"name":"ref.png","subfolder":"","type":"input"}`))
				case comfyPromptPath:
					var body struct {
						Prompt map[string]any `json:"prompt"`
					}
					if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
						t.Errorf("body is not JSON: %v", err)
					}
					submitted = body.Prompt
					_, _ = w.Write([]byte(`{"prompt_id":"task-2","node_errors":{}}`))
				default:
					t.Errorf("unexpected path %q", r.URL.Path)
				}
			}))
			defer server.Close()

			model := Model{
				ID: "h3-frames", Name: "H3 frames", Kind: generation.KindVideo, Protocol: ComfyUI,
				Generation: true, MaxReferenceImages: 2, Workflow: comfyFrameWorkflow,
			}
			definition := comfyDefinition(server.URL, model)
			if err := definition.Validate(); err != nil {
				t.Fatalf("validate = %v, want nil", err)
			}
			provider := &ComfyUIProvider{Definition: definition, Model: model}
			references := make([]string, 0, test.references)
			for index := 0; index < test.references; index++ {
				references = append(references, "data:image/png;base64,"+base64.StdEncoding.EncodeToString([]byte("bytes")))
			}
			if _, err := provider.Generate(context.Background(), generation.Request{Prompt: "go", ReferenceURLs: references}); err != nil {
				t.Fatalf("generate = %v", err)
			}

			if len(submitted) != len(test.wantNodes) {
				t.Fatalf("workflow has %d nodes, want %d: %v", len(submitted), len(test.wantNodes), submitted)
			}
			inputs, ok := submitted["5"].(map[string]any)
			if !ok {
				t.Fatalf("node 5 missing: %v", submitted)
			}
			frames, ok := inputs["inputs"].(map[string]any)
			if !ok {
				t.Fatalf("node 5 has no inputs: %v", inputs)
			}
			for name, target := range test.wantFrames {
				link, ok := frames[name].([]any)
				if !ok || len(link) != 2 || link[0] != target {
					t.Fatalf("%s = %#v, want a link to %q", name, frames[name], target)
				}
			}
			for _, name := range []string{"first_frame", "last_frame"} {
				if _, wanted := test.wantFrames[name]; wanted {
					continue
				}
				if _, present := frames[name]; present {
					t.Fatalf("%s survived although no reference covered it", name)
				}
			}
			for _, id := range []string{"1", "2"} {
				_, present := submitted[id]
				wanted := false
				for _, node := range test.wantNodes {
					if node == id {
						wanted = true
					}
				}
				if present != wanted {
					t.Fatalf("node %s present = %v, want %v", id, present, wanted)
				}
			}
		})
	}
}

func TestComfyUIGenerateRejections(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"prompt_id":"","node_errors":{"23":{"errors":[{"message":"invalid prompt"}]}}}`))
	}))
	defer server.Close()

	definition := comfyDefinition(server.URL, comfyModel())
	provider := &ComfyUIProvider{Definition: definition, Model: definition.Models[0]}

	if _, err := provider.Generate(context.Background(), generation.Request{}); err == nil || !strings.Contains(err.Error(), "prompt") {
		t.Fatalf("empty prompt error = %v, want the shared prompt error", err)
	}
	if _, err := provider.Generate(context.Background(), generation.Request{Prompt: "p", Model: "other"}); err == nil || !strings.Contains(err.Error(), "不一致") {
		t.Fatalf("model mismatch error = %v", err)
	}
	if _, err := provider.Generate(context.Background(), generation.Request{Prompt: "p", ReferenceURLs: []string{"a", "b"}}); err == nil || !strings.Contains(err.Error(), "参考素材最多 1 个") {
		t.Fatalf("reference limit error = %v", err)
	}
	// Omitted selections use the same defaults offered by the model catalog.
	if _, err := provider.Generate(context.Background(), generation.Request{Prompt: "p"}); err == nil || !strings.Contains(err.Error(), "节点 23") {
		t.Fatalf("default request error = %v", err)
	}
	// With every slot filled the instance rejection is surfaced with the node id.
	_, err := provider.Generate(context.Background(), generation.Request{Prompt: "p", Params: map[string]any{
		"duration": "4", "resolution": "0.2MP", "aspectRatio": "16:9",
	}})
	if err == nil || !strings.Contains(err.Error(), "节点 23") {
		t.Fatalf("node error = %v, want the node id", err)
	}
}

func TestComfyUIGetStates(t *testing.T) {
	history := ""
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != comfyHistoryPath+"task-1" {
			t.Errorf("path = %q, want %q", r.URL.Path, comfyHistoryPath+"task-1")
		}
		_, _ = w.Write([]byte(history))
	}))
	defer server.Close()

	definition := comfyDefinition(server.URL, comfyModel())
	provider := &ComfyUIProvider{Definition: definition, Model: definition.Models[0]}

	// ComfyUI writes history only once a prompt has run, so a miss means running.
	history = `{}`
	if response, err := provider.Get(context.Background(), "custom-local-abcd:task-1"); err != nil || response.Status != "running" {
		t.Fatalf("missing history = %#v, %v", response, err)
	}

	history = `{"task-1":{"status":{"completed":false,"status_str":"success"},"outputs":{}}}`
	if response, err := provider.Get(context.Background(), "custom-local-abcd:task-1"); err != nil || response.Status != "running" {
		t.Fatalf("unfinished history = %#v, %v", response, err)
	}

	history = `{"task-1":{"status":{"completed":true,"status_str":"success"},"outputs":{"9":{"gifs":[{"filename":"out.mp4","subfolder":"","type":"output"}]}}}}`
	response, err := provider.Get(context.Background(), "custom-local-abcd:task-1")
	if err != nil {
		t.Fatalf("completed history = %v", err)
	}
	if response.Status != "completed" || len(response.Assets) != 1 {
		t.Fatalf("response = %#v, want one completed asset", response)
	}
	if asset := response.Assets[0]; asset.Kind != generation.KindVideo || !strings.Contains(asset.URL, "/view?") ||
		!strings.Contains(asset.URL, "filename=out.mp4") || !strings.Contains(asset.URL, "type=output") {
		t.Fatalf("asset = %#v, want a /view download url", asset)
	}

	history = `{"task-1":{"status":{"completed":false,"status_str":"error","messages":[["execution_error",{"exception_message":"out of memory"}]]},"outputs":{}}}`
	if failed, err := provider.Get(context.Background(), "custom-local-abcd:task-1"); err != nil || failed.Status != "failed" || !strings.Contains(fmt.Sprint(failed.Metadata["error"]), "out of memory") {
		t.Fatalf("error history = %#v, %v", failed, err)
	}
	history = `{"task-1":{"status":{"completed":false,"status_str":"error","messages":[["execution_interrupted",{"node_id":"11"}]]},"outputs":{}}}`
	if failed, err := provider.Get(context.Background(), "custom-local-abcd:task-1"); err != nil || failed.Status != "failed" || !strings.Contains(fmt.Sprint(failed.Metadata["error"]), "execution_interrupted") {
		t.Fatalf("interrupted history = %#v, %v", failed, err)
	}

	history = `{"task-1":{"status":{"completed":true,"status_str":"success"},"outputs":{}}}`
	if failed, err := provider.Get(context.Background(), "custom-local-abcd:task-1"); err != nil || failed.Status != "failed" || !strings.Contains(fmt.Sprint(failed.Metadata["error"]), "没有输出") {
		t.Fatalf("empty output = %#v, %v", failed, err)
	}

	if _, err := provider.Get(context.Background(), "  "); err == nil {
		t.Fatal("empty task id must be rejected")
	}
}

func TestComfyUIHistoryPrefersKind(t *testing.T) {
	history := comfyHistory{}
	history.Outputs = map[string]struct {
		Videos []comfyAsset `json:"videos"`
		Gifs   []comfyAsset `json:"gifs"`
		Images []comfyAsset `json:"images"`
	}{
		"9": {Images: []comfyAsset{{Filename: "frame.png"}}, Gifs: []comfyAsset{{Filename: "clip.mp4"}}},
	}
	if asset, ok := history.asset(generation.KindImage); !ok || asset.Filename != "frame.png" {
		t.Fatalf("image asset = %#v, want frame.png", asset)
	}
	if asset, ok := history.asset(generation.KindVideo); !ok || asset.Filename != "clip.mp4" {
		t.Fatalf("video asset = %#v, want clip.mp4", asset)
	}
}

// comfyNodeInput reads one substituted input out of the decoded workflow payload.
func comfyNodeInput(workflow map[string]any, node, input string) string {
	entry, ok := workflow[node].(map[string]any)
	if !ok {
		return ""
	}
	inputs, ok := entry["inputs"].(map[string]any)
	if !ok {
		return ""
	}
	value, ok := inputs[input]
	if !ok {
		return ""
	}
	if text, ok := value.(string); ok {
		return text
	}
	encoded, err := json.Marshal(value)
	if err != nil {
		return ""
	}
	return string(encoded)
}
