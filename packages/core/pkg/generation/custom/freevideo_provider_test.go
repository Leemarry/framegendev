package custom

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

func TestComfyRandomSeedFitsJavaScriptIntegerRange(t *testing.T) {
	for i := 0; i < 1000; i++ {
		seed, err := strconv.ParseInt(comfySeed(map[string]any{"seed": -1}), 10, 64)
		if err != nil || seed < 0 || seed > (1<<53)-1 {
			t.Fatalf("random seed %d: %v", seed, err)
		}
	}
	if seed := comfySeed(map[string]any{"seed": 42}); seed != "42" {
		t.Fatalf("explicit seed changed: %s", seed)
	}
}

func TestFreeVideoReferenceBindingAndDuration(t *testing.T) {
	raw, err := os.ReadFile("../../../../../docs/parity/local-freevideo.provider.json")
	if err != nil {
		t.Fatal(err)
	}
	var definition Definition
	if err := json.Unmarshal(raw, &definition); err != nil {
		t.Fatal(err)
	}
	if err := definition.Validate(); err != nil {
		t.Fatal(err)
	}
	if len(definition.Models[0].VideoModes) == 0 || definition.Models[0].VideoModes[0] != "mixed" {
		t.Fatal("multi-reference mode must be the default")
	}
	seen := map[string]bool{}
	for count := 1; count <= 4; count++ {
		t.Run(fmt.Sprint(count), func(t *testing.T) {
			var graph map[string]any
			uploads := 0
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path == "/upload/image" {
					_, header, e := r.FormFile("image")
					if e != nil {
						t.Error(e)
						return
					}
					if seen[header.Filename] || r.FormValue("overwrite") != "false" {
						t.Error("upload name reused or overwrite enabled")
					}
					seen[header.Filename] = true
					uploads++
					_ = json.NewEncoder(w).Encode(map[string]string{"name": fmt.Sprintf("image-%d.png", uploads)})
					return
				}
				var body struct {
					Prompt map[string]any `json:"prompt"`
				}
				if e := json.NewDecoder(r.Body).Decode(&body); e != nil {
					t.Error(e)
				}
				graph = body.Prompt
				_ = json.NewEncoder(w).Encode(map[string]string{"prompt_id": "accepted"})
			}))
			defer server.Close()
			d := definition
			d.BaseURL = server.URL
			p := ComfyUIProvider{Definition: d, Model: d.Models[0]}
			refs := []string{"data:image/png;base64,YQ==", "data:image/png;base64,Yg==", "data:image/png;base64,Yw==", "data:image/png;base64,ZA=="}[:count]
			mode := "mixed"
			if count == 1 {
				mode = "singleImage"
			}
			_, err := p.Generate(context.Background(), generation.Request{Prompt: "人物转身", ReferenceURLs: refs, Params: map[string]any{"videoMode": mode, "duration": "5", "resolution": "768p", "aspectRatio": "16:9"}})
			if err != nil {
				t.Fatal(err)
			}
			generate := comfyNodeInputs(graph["1"])
			if generate["seconds"] != float64(5) || generate["width"] != float64(1344) || generate["height"] != float64(768) {
				t.Fatalf("wrong generation params: %v", generate)
			}
			seed, ok := generate["seed"].(float64)
			if !ok || seed < 0 || seed > (1<<53)-1 {
				t.Fatalf("seed outside FreeVideo's supported range: %v", generate["seed"])
			}
			media := comfyNodeInputs(graph["2"])
			for i := 0; i < 4; i++ {
				field := "reference"
				if i > 0 {
					field = fmt.Sprintf("reference_%d", i+1)
				}
				link, ok := media[field]
				if ok != (i < count) {
					t.Fatalf("reference %d: %v", i, link)
				}
				if i < count && !strings.Contains(fmt.Sprint(link), fmt.Sprint(30+i)) {
					t.Fatalf("wrong slot: %v", link)
				}
			}
			if uploads != count {
				t.Fatalf("uploads=%d", uploads)
			}
		})
	}
}
