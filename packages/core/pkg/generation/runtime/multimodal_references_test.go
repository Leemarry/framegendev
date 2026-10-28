package runtime

import (
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/multimodal"
)

func TestGenerationPreservesTypedAndLegacyMultimodalInputs(t *testing.T) {
	request := generation.Request{Prompt: "describe", Kind: generation.KindText, ReferenceURLs: []string{"https://example.com/p.png"}, ReferenceMedia: []generation.ReferenceMedia{
		{Kind: generation.KindImage, URL: "https://example.com/p.png"},
		{Kind: generation.KindAudio, Base64: "YXVkaW8=", MIMEType: "audio/mpeg"},
		{Kind: generation.KindVideo, URL: "https://example.com/v.mp4"},
	}}
	result, err := multimodalRequestFromGeneration(request)
	if err != nil {
		t.Fatal(err)
	}
	parts := result.Messages[0].Parts
	if len(parts) != 4 || parts[1].Modality != multimodal.ModalityImage || parts[2].Modality != multimodal.ModalityAudio || parts[3].Modality != multimodal.ModalityVideo {
		t.Fatalf("input loss: %+v", parts)
	}
	if parts[2].URI != "data:audio/mpeg;base64,YXVkaW8=" {
		t.Fatalf("audio bytes lost: %+v", parts[2])
	}
}
