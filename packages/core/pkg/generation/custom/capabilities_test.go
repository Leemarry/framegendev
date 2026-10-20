package custom

import (
	"context"
	"encoding/json"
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
	}{
		{"text", 0, false, false},
		{"endFrameOptional", 1, true, false},
		{"startFrameOptional", 1, false, true},
		{"startEndRequired", 2, true, true},
	} {
		t.Run(test.mode, func(t *testing.T) {
			d := h3Definition(t)
			var graph map[string]any
			uploads := 0
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path == "/upload/image" {
					uploads++
					_ = json.NewEncoder(w).Encode(map[string]string{"name": "image.png"})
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
				Params: map[string]any{"videoMode": test.mode, "duration": "10", "resolution": "768p", "aspectRatio": "9:16", "width": 1, "height": 1, "length": 1}})
			if err != nil {
				t.Fatal(err)
			}
			input := comfyNodeInputs(graph["5"])
			if input["width"] != float64(768) || input["height"] != float64(1344) || input["length"] != float64(243) {
				t.Fatalf("selected settings did not reach workflow: %v", input)
			}
			_, first := input["first_frame"]
			_, last := input["last_frame"]
			if first != test.first || last != test.last || uploads != test.count {
				t.Fatalf("frame binding: %v, uploads %d", input, uploads)
			}
			if _, ok := graph["16"]; ok != test.first {
				t.Fatal("unused first-frame loader retained")
			}
			if _, ok := graph["17"]; ok != test.last {
				t.Fatal("unused last-frame loader retained")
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
