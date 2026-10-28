package custom

import (
	"fmt"
	"regexp"
	"strings"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

var openAIVideoSize = regexp.MustCompile(`^[1-9][0-9]*x[1-9][0-9]*$`)

// openAIVideosPayload follows the dedicated Videos input names. Relay JSON
// requests continue to use the existing async-media payload implementation.
func (p *AsyncMediaProvider) openAIVideosPayload(request generation.Request) (map[string]any, error) {
	result := map[string]any{"model": p.Model.ID, "prompt": request.Prompt}
	if value, ok := request.Params["duration"]; ok && value != nil && value != "" {
		result["seconds"] = fmt.Sprint(value)
	}
	size, _ := request.Params["size"].(string)
	if size == "" {
		resolution, _ := request.Params["resolution"].(string)
		ratio, _ := request.Params["aspectRatio"].(string)
		if pixels, ok := p.Model.Pixels.Pixel(resolution, ratio); ok {
			size = fmt.Sprintf("%dx%d", pixels[0], pixels[1])
		}
	}
	if size != "" {
		if !openAIVideoSize.MatchString(size) {
			return nil, fmt.Errorf("OpenAI 视频 size 须为宽x高，或由模型 pixels 映射")
		}
		result["size"] = size
	}
	references, err := generation.NormalizeReferences(request)
	if err != nil {
		return nil, err
	}
	if len(references) > 1 {
		return nil, fmt.Errorf("OpenAI Videos input_reference 只接受一张首帧图片")
	}
	if len(references) == 1 {
		reference := references[0]
		if reference.Kind != generation.KindImage || reference.Role == generation.ReferenceRoleLastFrame {
			return nil, fmt.Errorf("OpenAI Videos input_reference 仅接受首帧图片")
		}
		imageURL := strings.TrimSpace(reference.URL)
		if imageURL == "" && reference.Base64 != "" {
			mime := reference.MIMEType
			if mime == "" {
				mime = "image/png"
			}
			imageURL = "data:" + mime + ";base64," + reference.Base64
		}
		if imageURL == "" {
			return nil, fmt.Errorf("首帧图片缺少可发送内容")
		}
		result["input_reference"] = map[string]any{"image_url": imageURL}
	}
	return result, nil
}
