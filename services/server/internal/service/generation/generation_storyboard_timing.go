package generation

import (
	"fmt"
	"strconv"
	"strings"

	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	docs "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/documents"
)

func validateGenerationStoryboardTiming(payload generationMessageRequest, route coregeneration.ModelRoute) error {
	if route.Kind != coregeneration.KindVideo {
		return nil
	}
	if GenerationResourceTypeForRequest(payload) != "storyboard" && !docs.HasStoryboardSegment(payload.Prompt) {
		return nil
	}
	if enabled, ok := payload.Params["durationEnabled"].(bool); ok && !enabled {
		return fmt.Errorf("分镜视频必须启用时长参数")
	}
	value, ok := payload.Params["duration"]
	if !ok || value == nil {
		return fmt.Errorf("分镜视频缺少请求时长")
	}
	duration, err := strconv.ParseFloat(strings.TrimSpace(fmt.Sprint(value)), 64)
	if err != nil {
		return fmt.Errorf("分镜视频请求时长无效")
	}
	return docs.ValidateStoryboardSegmentTiming(storyboardSegmentTimingText(payload), docs.PlusSegmentMinSeconds, docs.PlusSegmentMaxSeconds, &duration)
}

// storyboardSegmentTimingText is the text the segment contract is checked
// against. The segment heading (段/镜NN Ns｜…) belongs to the storyboard
// document while the submitted prompt is only the editable body — the composer
// strips the heading because the dialog title already shows it. When the request
// resolved to a document section, that heading comes back from the document so
// an untouched body is not rejected for a title it was never asked to carry.
// Every other field (时长、镜头时间码) is still read from the submitted prompt,
// so an edited body keeps being checked as edited.
func storyboardSegmentTimingText(payload generationMessageRequest) string {
	heading := strings.TrimSpace(payload.DocumentSectionHeading)
	if heading == "" || docs.HasStoryboardSegment(payload.Prompt) {
		return payload.Prompt
	}
	return heading + "\n" + payload.Prompt
}
