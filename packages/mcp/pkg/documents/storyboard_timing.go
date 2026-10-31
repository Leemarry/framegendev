package documents

import (
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
)

//go:generate node generate_storyboard_timing.mjs

var storyboardSegmentHeader = regexp.MustCompile(`(?m)^\s*(?:##\s*)?(?:段|镜)\d{1,3}\s+(\d+(?:\.\d+)?)\s*s(?:\s*[｜|].*)?\s*$`)
var storyboardSegmentDuration = regexp.MustCompile(`(?m)^\s*(?:[-*+]\s+)?时长\s*[：:]\s*(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*$`)
var storyboardCutRange = regexp.MustCompile(`(?m)^\s*镜头\d+\s*[（(]\s*(\d+(?:\.\d+)?)\s*[–—-]\s*(\d+(?:\.\d+)?)\s*秒`)

// HasStoryboardSegment reports whether text has an explicit segment heading.
func HasStoryboardSegment(text string) bool { return storyboardSegmentHeader.MatchString(text) }

// ValidateStoryboardSegmentTiming validates a single segment without changing it.
// The caller supplies the active contract's min and max and may omit requestedSeconds
// when checking a document rather than a submission.
func ValidateStoryboardSegmentTiming(text string, min, max float64, requestedSeconds *float64) error {
	headers := storyboardSegmentHeader.FindAllStringSubmatch(text, -1)
	if len(headers) != 1 {
		return fmt.Errorf("分镜必须包含一个带时长的段标题，例如「## 镜02 4s｜风铃响·她进门」")
	}
	durations := storyboardSegmentDuration.FindAllStringSubmatch(text, -1)
	if len(durations) != 1 {
		return fmt.Errorf("分镜正文需要在单独一行写「时长：4秒」（与上方时长选择无关，不能省略或写在句子里）")
	}
	title, _ := strconv.ParseFloat(headers[0][1], 64)
	duration, _ := strconv.ParseFloat(durations[0][1], 64)
	if math.Trunc(title) != title || math.Trunc(duration) != duration {
		return fmt.Errorf("分镜段总时长必须是整数秒")
	}
	if duration < min || duration > max {
		return fmt.Errorf("分镜段时长须为 %.0f–%.0f 秒", min, max)
	}
	if title != duration {
		return fmt.Errorf("分镜标题时长 %.1f 秒与正文 %.1f 秒不一致", title, duration)
	}
	cuts := storyboardCutRange.FindAllStringSubmatch(text, -1)
	if len(cuts) > 0 {
		last := 0.0
		for _, cut := range cuts {
			start, _ := strconv.ParseFloat(cut[1], 64)
			end, _ := strconv.ParseFloat(cut[2], 64)
			if math.Abs(start-last) > 1e-9 || end <= start {
				return fmt.Errorf("分镜内部时间不连续或倒序")
			}
			last = end
		}
		if math.Abs(last-duration) > 1e-9 {
			return fmt.Errorf("最后镜头结束于 %.1f 秒，与段长 %.1f 秒不一致", last, duration)
		}
	}
	if requestedSeconds != nil && (*requestedSeconds != duration || math.Trunc(*requestedSeconds) != *requestedSeconds) {
		return fmt.Errorf("请求时长 %.1f 秒与分镜时长 %.1f 秒不一致", *requestedSeconds, duration)
	}
	return nil
}

// StoryboardSegmentText extracts one H2 section for timing validation.
func StoryboardSegmentText(title string, lines []string) string {
	return "## " + title + "\n" + strings.Join(lines, "\n")
}
