package custom

import (
	"fmt"
	"strings"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/multimodal"
)

func mapRequestFields(payload map[string]any, wire Wire, promptKey string) (map[string]any, error) {
	result := map[string]any{}
	for key, value := range wire.Extra {
		if err := setField(result, key, value); err != nil {
			return nil, err
		}
	}
	mapping := map[string]string{"model": wire.ModelField, promptKey: wire.PromptField, "duration": wire.DurationField, "aspect_ratio": wire.RatioField, "resolution": wire.ResolutionField, "quality": wire.QualityField, "image_urls": wire.ReferenceField}
	for key, value := range payload {
		if err := setField(result, fieldOr(mapping[key], key), value); err != nil {
			return nil, err
		}
	}
	return result, nil
}

func (p *TextProvider) mediaPart(part multimodal.Part, uri string, tryImageInput bool) (map[string]any, error) {
	allowed := part.Modality == multimodal.ModalityImage && p.Model.Vision
	if caps := p.Model.Capabilities; caps != nil {
		allowed = caps.Unknown || len(caps.Input) == 0 || containsString(caps.Input, string(part.Modality))
	}
	if tryImageInput && part.Modality == multimodal.ModalityImage {
		allowed = true
	}
	if !allowed {
		return nil, fmt.Errorf("该模型声明不支持 %s 附件", part.Modality)
	}
	source := map[string]any{"type": "url", "url": uri}
	encoded, mimeType := "", part.MIMEType
	if strings.HasPrefix(uri, "data:") {
		metadata, data, ok := strings.Cut(uri[5:], ",")
		if !ok || !strings.HasSuffix(metadata, ";base64") {
			return nil, fmt.Errorf("无效的附件 data URL")
		}
		encoded = data
		mimeType = strings.TrimSuffix(metadata, ";base64")
		source = map[string]any{"type": "base64", "media_type": mimeType, "data": data}
	}
	if p.Model.Protocol == Anthropic {
		return map[string]any{"type": string(part.Modality), "source": source}, nil
	}
	if part.Modality == multimodal.ModalityImage {
		if p.Model.Protocol == Responses {
			return map[string]any{"type": "input_image", "image_url": uri}, nil
		}
		return map[string]any{"type": "image_url", "image_url": map[string]string{"url": uri}}, nil
	}
	if part.Modality == multimodal.ModalityAudio && encoded != "" {
		format := strings.TrimPrefix(mimeType, "audio/")
		if format == "mpeg" {
			format = "mp3"
		}
		return map[string]any{"type": "input_audio", "input_audio": map[string]string{"data": encoded, "format": format}}, nil
	}
	// Relays declaring additional media inputs receive explicit typed parts.
	// The upstream, not a local guessed capability list, validates extensions.
	field := string(part.Modality) + "_url"
	if p.Model.Protocol == Responses {
		return map[string]any{"type": "input_" + string(part.Modality), field: uri}, nil
	}
	return map[string]any{"type": field, field: map[string]string{"url": uri}}, nil
}
