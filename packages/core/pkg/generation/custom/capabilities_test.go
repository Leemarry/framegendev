package custom

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

func h3Definition(t *testing.T) Definition {
	t.Helper()
	data, err := os.ReadFile("../../../../../docs/parity/local-minimax-h3.provider.json")
	if err != nil {
		t.Fatal(err)
	}
	var d Definition
	if err := json.Unmarshal(data, &d); err != nil {
		t.Fatal(err)
	}
	if err := d.Validate(); err != nil {
		t.Fatal(err)
	}
	return d
}

func TestH3ConfiguredModesReachWorkflow(t *testing.T) {
	for _, test := range []struct {
		mode        string
		count       int
		first, last bool
		duration    string
		frames      float64
	}{
		{"text", 0, false, false, "10", 243},
		{"endFrameOptional", 1, true, false, "10", 243},
		{"startFrameOptional", 1, false, true, "10", 243},
		{"startEndRequired", 2, true, true, "10", 243},
		{"startEndRequired", 2, true, true, "4", 107},
	} {
		t.Run(test.mode+"/"+test.duration+"s", func(t *testing.T) {
			d := h3Definition(t)
			var graph map[string]any
			uploads := 0
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path == "/upload/image" {
					uploads++
					_ = json.NewEncoder(w).Encode(map[string]string{"name": fmt.Sprintf("image-%d.png", uploads)})
					return
				}
				var body struct {
					Prompt map[string]any `json:"prompt"`
				}
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					t.Error(err)
				}
				graph = body.Prompt
				_ = json.NewEncoder(w).Encode(map[string]string{"prompt_id": "accepted"})
			}))
			defer server.Close()
			d.BaseURL = server.URL
			p := ComfyUIProvider{Definition: d, Model: d.Models[0]}
			refs := []string{"data:image/png;base64,YQ==", "data:image/png;base64,Yg=="}[:test.count]
			_, err := p.Generate(context.Background(), generation.Request{Prompt: "人物转身", ReferenceURLs: refs,
				Params: map[string]any{"videoMode": test.mode, "duration": test.duration, "resolution": "768p", "aspectRatio": "9:16", "width": 1, "height": 1, "length": 1}})
			if err != nil {
				t.Fatal(err)
			}
			input := comfyNodeInputs(graph["5"])
			if input["width"] != float64(768) || input["height"] != float64(1344) || input["length"] != test.frames {
				t.Fatalf("selected settings did not reach workflow: %v", input)
			}
			_, first := input["first_frame"]
			_, last := input["last_frame"]
			if first != test.first || last != test.last || uploads != test.count {
				t.Fatalf("frame binding: %v, uploads %d", input, uploads)
			}
			for slot, node := range map[string]string{"first_frame": "16", "last_frame": "17"} {
				if raw, ok := input[slot]; ok {
					link, ok := raw.([]any)
					if !ok || len(link) != 2 || link[0] != node || link[1] != float64(0) {
						t.Fatalf("%s has unexpected link: %v", slot, raw)
					}
				}
			}
			if _, ok := graph["16"]; ok != test.first {
				t.Fatal("unused first-frame loader retained")
			}
			if _, ok := graph["17"]; ok != test.last {
				t.Fatal("unused last-frame loader retained")
			}
			if test.first && comfyNodeInputs(graph["16"])["image"] != "image-1.png" {
				t.Fatal("first frame did not receive the first reference")
			}
			lastIndex := test.count
			if test.last && comfyNodeInputs(graph["17"])["image"] != fmt.Sprintf("image-%d.png", lastIndex) {
				t.Fatal("last frame did not receive the last reference")
			}
		})
	}
}

func TestH3RejectsInvalidSelectionsBeforeNetwork(t *testing.T) {
	d := h3Definition(t)
	d.BaseURL = "http://127.0.0.1:1"
	p := ComfyUIProvider{Definition: d, Model: d.Models[0]}
	for _, test := range []struct {
		params map[string]any
		refs   []string
		want   string
	}{
		{map[string]any{"duration": "11"}, nil, "duration"},
		{map[string]any{"resolution": "2K"}, nil, "resolution"},
		{map[string]any{"aspectRatio": "4:3"}, nil, "aspectRatio"},
		{map[string]any{"videoMode": "singleImage"}, []string{"image"}, "未声明"},
		{map[string]any{"videoMode": "startEndRequired"}, []string{"image"}, "需要 2"},
		{map[string]any{"videoMode": "text"}, []string{"image"}, "需要 0"},
	} {
		_, err := p.Generate(context.Background(), generation.Request{Prompt: "test", Params: test.params, ReferenceURLs: test.refs})
		if err == nil || !strings.Contains(err.Error(), test.want) {
			t.Fatalf("params %v: %v", test.params, err)
		}
	}
}

func TestH3EightStepLandscapeWorkflow(t *testing.T) {
	d := h3Definition(t)
	if len(d.Models) != 2 || d.Models[1].ID != "MiniMax-H3-FL2VA-W6A8-Turbo8-768p" {
		t.Fatal("8-step H3 model missing")
	}
	var graph map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/upload/image" {
			_ = json.NewEncoder(w).Encode(map[string]string{"name": "ref.png"})
			return
		}
		var body struct {
			Prompt map[string]any `json:"prompt"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		graph = body.Prompt
		_ = json.NewEncoder(w).Encode(map[string]string{"prompt_id": "accepted"})
	}))
	defer server.Close()
	d.BaseURL = server.URL
	p := ComfyUIProvider{Definition: d, Model: d.Models[1]}
	_, err := p.Generate(context.Background(), generation.Request{
		Prompt: "修表", ReferenceURLs: []string{"data:image/png;base64,YQ==", "data:image/png;base64,Yg=="},
		Params: map[string]any{"videoMode": "startEndRequired", "duration": "4", "resolution": "768p", "aspectRatio": "16:9"},
	})
	if err != nil {
		t.Fatal(err)
	}
	input := comfyNodeInputs(graph["5"])
	if input["width"] != float64(1344) || input["height"] != float64(768) || input["length"] != float64(107) {
		t.Fatalf("landscape settings: %v", input)
	}
	if comfyNodeInputs(graph["6"])["lora_name"] != "minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors" ||
		comfyNodeInputs(graph["8"])["sampler_name"] != "euler" || comfyNodeInputs(graph["9"])["steps"] != float64(8) {
		t.Fatal("8-step LoRA and sampler settings do not match tested workflow")
	}
	shift := comfyNodeInputs(graph["18"])
	if shift["shift_video"] != float64(6) || shift["shift_audio"] != float64(3) {
		t.Fatalf("shift settings: %v", shift)
	}
	for _, slot := range []string{"first_frame", "last_frame"} {
		if _, ok := input[slot]; !ok {
			t.Fatalf("missing %s", slot)
		}
	}
}

func TestDeclaredParameterCombinations(t *testing.T) {
	d := h3Definition(t)
	m := d.Models[0]
	m.ParamCombos = []generation.ParamCombo{{Params: []string{"duration", "resolution"}, Allowed: [][]string{{"4", "768p"}, {"10", "0.2MP"}}}}
	_, err := prepareModelRequest(d, m, generation.Request{Params: map[string]any{"duration": "10", "resolution": "768p"}})
	if err == nil {
		t.Fatal("accepted unsupported duration/resolution combination")
	}
	_, err = prepareModelRequest(d, m, generation.Request{Params: map[string]any{"duration": "10", "resolution": "0.2MP"}})
	if err != nil {
		t.Fatal(err)
	}
	m.Workflow = strings.ReplaceAll(m.Workflow, "{{length}}", "107")
	d.Models[0] = m
	if err := d.Validate(); err == nil {
		t.Fatal("accepted a duration dropdown with a fixed workflow length")
	}
}
