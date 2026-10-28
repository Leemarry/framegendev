package custom

import (
	"encoding/json"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

// The documented OpenAI shape is a configuration of the common media adapter,
// not a host-name or model-name branch in the runtime.
func TestDeclarativeStandardVideoSecondsSizeAndReferenceObject(t *testing.T) {
	var d Definition
	raw := `{"schemaVersion":2,"id":"standard","name":"Standard","baseURL":"https://example.com/v1","models":[{"id":"video-model","capabilities":{"input":["text","image"],"output":["video"],"params":{"durations":["8"],"resolutions":["720p"],"ratios":["16:9"],"maxReferenceImages":1}},"pixels":{"720p":{"16:9":[1280,720]}},"requestOverride":{"durationField":"seconds","durationAsString":true,"sizeField":"size","imagesField":"input_reference.image_url","referenceShape":"single"}}]}`
	if err := json.Unmarshal([]byte(raw), &d); err != nil {
		t.Fatal(err)
	}
	if err := d.Validate(); err != nil {
		t.Fatal(err)
	}
	p := &AsyncMediaProvider{Definition: d, Model: d.Models[0]}
	payload, err := p.payload(generation.Request{Prompt: "p", Params: map[string]any{"duration": "8", "resolution": "720p", "aspectRatio": "16:9"}, ReferenceURLs: []string{"https://example.com/start.png"}})
	if err != nil {
		t.Fatal(err)
	}
	if payload["seconds"] != "8" || payload["size"] != "1280x720" || digPath(payload, "input_reference.image_url") != "https://example.com/start.png" {
		t.Fatalf("wrong shape: %+v", payload)
	}
	for _, key := range []string{"duration", "resolution", "aspect_ratio", "image_urls"} {
		if _, ok := payload[key]; ok {
			t.Fatalf("unmapped field %s leaked", key)
		}
	}
}
