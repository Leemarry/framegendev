package custom

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/multimodal"
)

func TestTextAudioAndVideoInputsAreNotSilentlyDropped(t *testing.T) {
	d := decodeV2(t, `[{"id":"multimodal","capabilities":{"input":["text","image","audio","video"],"output":["text"]}}]`)
	m := d.Normalize().Models[0]
	provider := &TextProvider{Definition: d, Model: m}
	request := textRequest()
	request.Messages[0].Parts = append(request.Messages[0].Parts, multimodal.Part{Modality: multimodal.ModalityAudio, URI: "data:audio/mpeg;base64,YXVkaW8="}, multimodal.Part{Modality: multimodal.ModalityVideo, URI: "https://example.com/video.mp4"})
	payload, _, err := provider.payload(request, false)
	if err != nil {
		t.Fatal(err)
	}
	data, _ := json.Marshal(payload)
	for _, want := range []string{"input_audio", "YXVkaW8=", "mp3", "video_url", "https://example.com/video.mp4"} {
		if !strings.Contains(string(data), want) {
			t.Fatalf("missing %s: %s", want, data)
		}
	}
	m.Capabilities = &Capabilities{Input: []string{"text"}, Output: []generation.Kind{generation.KindText}}
	provider.Model = d.NormalizeModel(m)
	if _, _, err = provider.payload(request, false); err == nil {
		t.Fatal("ignored declared input limitation")
	}
}

func TestExplicitImageAttemptUsesProtocolImageField(t *testing.T) {
	d := decodeV2(t, `[{"id":"text-model","capabilities":{"input":["text"],"output":["text"]}}]`)
	provider := &TextProvider{Definition: d, Model: d.Normalize().Models[0]}
	request := textRequest()
	request.Messages[0].Parts = append(request.Messages[0].Parts, multimodal.Part{Modality: multimodal.ModalityImage, URI: "data:image/png;base64,YWJj"})
	if _, _, err := provider.payload(request, false); err == nil {
		t.Fatal("unverified image should require explicit attempt")
	}
	request.Options.Metadata = map[string]any{"try_image_input": true}
	payload, _, err := provider.payload(request, false)
	if err != nil {
		t.Fatal(err)
	}
	data, _ := json.Marshal(payload)
	if !strings.Contains(string(data), `"image_url":{"url":"data:image/png;base64,YWJj"}`) {
		t.Fatalf("missing image: %s", data)
	}
}

func TestAsyncFrameModesMapLegacyURLsIntoDistinctRoles(t *testing.T) {
	d := decodeV2(t, `[{"id":"clip","name":"Clip","capabilities":{"input":["image","text"],"output":["video"],"operations":["generate","firstFrame","lastFrame"]},"videoModes":["startEndRequired"]}]`)
	if err := d.Validate(); err != nil {
		t.Fatal(err)
	}
	p := &AsyncMediaProvider{Definition: d, Model: d.Models[0]}
	payload, err := p.payload(generation.Request{Prompt: "p", ReferenceURLs: []string{"https://example.com/start.png", "https://example.com/end.png"}, Params: map[string]any{"videoMode": "startEndRequired"}})
	if err != nil {
		t.Fatal(err)
	}
	if payload["first_frame"] != "https://example.com/start.png" || payload["last_frame"] != "https://example.com/end.png" {
		t.Fatalf("frame roles lost: %+v", payload)
	}
	if _, ok := payload["image_urls"]; ok {
		t.Fatal("frame roles duplicated into generic references")
	}
}
