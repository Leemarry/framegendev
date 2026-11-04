package custom

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

func TestRef2VAReferenceImagesReachConditioning(t *testing.T) {
	raw, err := os.ReadFile("../../../../../docs/parity/local-minimax-h3-ref2va.provider.json")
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
	for count := 1; count <= 4; count++ {
		t.Run(fmt.Sprint(count), func(t *testing.T) {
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
			d := definition
			d.BaseURL = server.URL
			p := ComfyUIProvider{Definition: d, Model: d.Models[0]}
			refs := []string{"data:image/png;base64,YQ==", "data:image/png;base64,Yg==", "data:image/png;base64,Yw==", "data:image/png;base64,ZA=="}[:count]
			mode := "mixed"
			if count == 1 {
				mode = "singleImage"
			}
			_, err := p.Generate(context.Background(), generation.Request{Prompt: "人物转身", ReferenceURLs: refs, Params: map[string]any{"videoMode": mode, "duration": "4", "resolution": "0.2MP", "aspectRatio": "16:9"}})
			if err != nil {
				t.Fatal(err)
			}
			inputs := comfyNodeInputs(graph["7"])
			if uploads != count || inputs["width"] != float64(608) || inputs["height"] != float64(352) || inputs["length"] != float64(107) {
				t.Fatalf("unexpected graph: uploads=%d inputs=%v", uploads, inputs)
			}
			for i := 0; i < 4; i++ {
				node := fmt.Sprint(30 + i)
				link, exists := inputs[fmt.Sprintf("ref_images.ref_image_%d", i)]
				if exists != (i < count) {
					t.Fatalf("reference %d exists=%v", i, exists)
				}
				if i < count {
					ids, ok := link.([]any)
					if !ok || len(ids) != 2 || ids[0] != node || comfyNodeInputs(graph[node])["image"] != fmt.Sprintf("image-%d.png", i+1) {
						t.Fatalf("bad reference %d: %v", i, link)
					}
				} else if _, exists := graph[node]; exists {
					t.Fatalf("unused loader %s remains", node)
				}
			}
			if _, exists := inputs["first_frame"]; exists {
				t.Fatal("reference incorrectly bound as first frame")
			}
			if _, exists := inputs["last_frame"]; exists {
				t.Fatal("reference incorrectly bound as last frame")
			}
		})
	}
}
