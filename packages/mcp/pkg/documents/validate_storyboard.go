package documents

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

// StoryboardIssue is one problem found while validating a storyboard document.
// Code is stable so callers (MCP tools, gates, UI) can key off it.
type StoryboardIssue struct {
	Severity string `json:"severity"` // error | warning
	Code     string `json:"code"`
	Message  string `json:"message"`
	Line     int    `json:"line"`
	Shot     string `json:"shot,omitempty"`
}

// StoryboardValidateOptions carries the thresholds a storyboard is checked against.
// Zero values mean "use DefaultStoryboardValidateOptions".
type StoryboardValidateOptions struct {
	MinShots          int
	MaxShots          int
	MinSeconds        float64
	MaxSeconds        float64
	LongShotSeconds   float64
	HardMaxSeconds    float64
	MinEpisodeSeconds float64
	MaxEpisodeSeconds float64
}

// DefaultStoryboardValidateOptions returns the project-wide storyboard thresholds
// aligned with the Plus contract: one segment per H2, 4–15 seconds;
// the number and total duration of segments are project decisions.
func DefaultStoryboardValidateOptions() StoryboardValidateOptions {
	return StoryboardValidateOptions{
		MinShots:          0,
		MaxShots:          0,
		MinSeconds:        PlusSegmentMinSeconds,
		MaxSeconds:        PlusSegmentMaxSeconds,
		LongShotSeconds:   PlusSegmentMaxSeconds,
		HardMaxSeconds:    PlusSegmentMaxSeconds,
		MinEpisodeSeconds: 0,
		MaxEpisodeSeconds: 0,
	}
}

var (
	storyboardHeadingPattern = regexp.MustCompile(`^##\s+(.+)$`)
	storyboardH3Pattern      = regexp.MustCompile(`^###\s+`)
	storyboardShotTitle      = regexp.MustCompile(`^(?:镜|段)(\d{2,3})\s+(\d+(?:\.\d+)?)s(?:\s*｜\s*(.*))?$`)
	// The optional list marker keeps Markdown bullet style ("- 景别：近景")
	// equivalent to the plain form ("景别：近景"); both are natural for agents.
	storyboardFieldPattern   = regexp.MustCompile(`^(?:[-*+]\s+)?(景别|视角|运镜|时长|动作|台词)\s*[：:]\s*(.*)$`)
	storyboardSecondsPattern = regexp.MustCompile(`^(\d+(?:\.\d+)?)\s*秒?$`)
)

// storyboardRequiredFields lists the six fields every shot must carry.
var storyboardRequiredFields = []string{"景别", "视角", "运镜", "时长", "动作", "台词"}

// ValidateStoryboardDocument checks a storyboard document that follows the
// "one shot per H2" contract: no H3, no tables, six fields per shot,
// and per-shot / per-episode duration limits. Missing references are reviewed separately.
func ValidateStoryboardDocument(content string, opts StoryboardValidateOptions) []StoryboardIssue {
	if opts.MinShots == 0 && opts.MaxShots == 0 {
		opts = DefaultStoryboardValidateOptions()
	}

	lines := SplitMarkdownLines(content)
	issues := make([]StoryboardIssue, 0)
	shots := make([]storyboardShot, 0)
	current := -1
	inFence := false

	for index, raw := range lines {
		lineNumber := index + 1
		trimmed := strings.TrimSpace(raw)
		if strings.HasPrefix(trimmed, "```") {
			inFence = !inFence
			continue
		}
		if inFence {
			continue
		}

		if storyboardH3Pattern.MatchString(trimmed) {
			issues = append(issues, StoryboardIssue{
				Severity: "error",
				Code:     "storyboard.h3",
				Message:  "三级标题不是独立生成段；请使用普通正文描述段内镜头",
				Line:     lineNumber,
			})
			continue
		}

		if match := storyboardHeadingPattern.FindStringSubmatch(trimmed); match != nil {
			title := strings.TrimSpace(match[1])
			shots = append(shots, storyboardShot{title: title, line: lineNumber, fields: map[string]string{}})
			current = len(shots) - 1
			if parsed := storyboardShotTitle.FindStringSubmatch(title); parsed != nil {
				seconds, _ := strconv.ParseFloat(parsed[2], 64)
				shots[current].declaredSeconds = seconds
				shots[current].hasDeclared = true
			}
			continue
		}

		if current < 0 {
			continue
		}

		shots[current].raw = append(shots[current].raw, raw)

		if strings.HasPrefix(trimmed, "|") {
			issues = append(issues, StoryboardIssue{
				Severity: "error",
				Code:     "storyboard.table",
				Message:  "分镜正文出现表格：表格里的镜头拿不到正文，画布读不到信息",
				Line:     lineNumber,
				Shot:     shots[current].title,
			})
			continue
		}

		if match := storyboardFieldPattern.FindStringSubmatch(trimmed); match != nil {
			field := match[1]
			value := strings.TrimSpace(match[2])
			shots[current].fields[field] = value
			if field == "动作" {
				shots[current].hasAction = true
			}
			if field == "时长" {
				if seconds, ok := parseStoryboardSeconds(value); ok {
					shots[current].seconds = seconds
					shots[current].hasSeconds = true
				}
			}
			continue
		}

		if strings.Contains(trimmed, "mention://") {
			shots[current].mentions++
		}
	}

	if len(shots) == 0 {
		issues = append(issues, StoryboardIssue{
			Severity: "error",
			Code:     "storyboard.no_shots",
			Message:  "没有任何二级标题：分镜必须一段一个 H2，否则生成不出任何片段",
			Line:     0,
		})
		return issues
	}

	totalSeconds := 0.0
	for _, shot := range shots {
		issues = append(issues, validateStoryboardShot(shot, opts)...)
		totalSeconds += shot.seconds
	}

	if opts.MaxShots > 0 && (len(shots) < opts.MinShots || len(shots) > opts.MaxShots) {
		issues = append(issues, StoryboardIssue{
			Severity: "warning",
			Code:     "storyboard.shot_count",
			Message:  fmt.Sprintf("镜头数 %d，建议 %d–%d 个", len(shots), opts.MinShots, opts.MaxShots),
			Line:     0,
		})
	}

	if opts.MaxEpisodeSeconds > 0 && (totalSeconds < opts.MinEpisodeSeconds || totalSeconds > opts.MaxEpisodeSeconds) {
		issues = append(issues, StoryboardIssue{
			Severity: "warning",
			Code:     "storyboard.episode_duration",
			Message:  fmt.Sprintf("全集合计 %.1f 秒，建议 %.0f–%.0f 秒", totalSeconds, opts.MinEpisodeSeconds, opts.MaxEpisodeSeconds),
			Line:     0,
		})
	}

	return issues
}

type storyboardShot struct {
	title           string
	raw             []string
	line            int
	fields          map[string]string
	seconds         float64
	hasSeconds      bool
	declaredSeconds float64
	hasDeclared     bool
	hasAction       bool
	mentions        int
}

func validateStoryboardShot(shot storyboardShot, opts StoryboardValidateOptions) []StoryboardIssue {
	issues := make([]StoryboardIssue, 0, len(storyboardRequiredFields)+4)

	if !shot.hasDeclared {
		code := "storyboard.title_format"
		message := "标题格式应为「段NN NNs｜落点」，例如「段07 08s｜讲台上·拉链」"
		if isStoryboardMetaHeading(shot.title) {
			code = "storyboard.non_shot_heading"
			message = "「" + shot.title + "」也是二级标题，会被当成一个段去生成。总览/说明/统计必须写在第一个 H2 之前"
		}
		issues = append(issues, StoryboardIssue{
			Severity: "error",
			Code:     code,
			Message:  message,
			Line:     shot.line,
			Shot:     shot.title,
		})
	}

	for _, field := range storyboardRequiredFields {
		if field == "动作" {
			if !shot.hasAction {
				issues = append(issues, StoryboardIssue{
					Severity: "error",
					Code:     "storyboard.missing_field",
					Message:  "缺字段「动作：」",
					Line:     shot.line,
					Shot:     shot.title,
				})
			}
			continue
		}
		if strings.TrimSpace(shot.fields[field]) == "" {
			issues = append(issues, StoryboardIssue{
				Severity: "error",
				Code:     "storyboard.missing_field",
				Message:  "缺字段「" + field + "：」",
				Line:     shot.line,
				Shot:     shot.title,
			})
		}
	}

	if !shot.hasSeconds {
		issues = append(issues, StoryboardIssue{
			Severity: "error",
			Code:     "storyboard.bad_duration",
			Message:  "「时长：」必须是数字加「秒」，例如「时长：8秒」",
			Line:     shot.line,
			Shot:     shot.title,
		})
	} else {
		switch {
		case shot.seconds > opts.HardMaxSeconds:
			issues = append(issues, StoryboardIssue{
				Severity: "error",
				Code:     "storyboard.too_long",
				Message:  fmt.Sprintf("%.1f 秒超过硬上限 %.0f 秒", shot.seconds, opts.HardMaxSeconds),
				Line:     shot.line,
				Shot:     shot.title,
			})
		case shot.seconds > opts.LongShotSeconds:
			issues = append(issues, StoryboardIssue{
				Severity: "warning",
				Code:     "storyboard.long_shot",
				Message:  fmt.Sprintf("%.1f 秒超过 %.0f 秒，必须在本镜写明「长镜理由：…」", shot.seconds, opts.LongShotSeconds),
				Line:     shot.line,
				Shot:     shot.title,
			})
		case shot.seconds < opts.MinSeconds:
			issues = append(issues, StoryboardIssue{
				Severity: "warning",
				Code:     "storyboard.too_short",
				Message:  fmt.Sprintf("%.1f 秒低于建议下限 %.0f 秒，切得太碎", shot.seconds, opts.MinSeconds),
				Line:     shot.line,
				Shot:     shot.title,
			})
		case shot.seconds > opts.MaxSeconds:
			issues = append(issues, StoryboardIssue{
				Severity: "warning",
				Code:     "storyboard.over_shot_limit",
				Message:  fmt.Sprintf("%.1f 秒超过单镜建议上限 %.0f 秒", shot.seconds, opts.MaxSeconds),
				Line:     shot.line,
				Shot:     shot.title,
			})
		}

		if shot.hasDeclared && shot.declaredSeconds != shot.seconds {
			issues = append(issues, StoryboardIssue{
				Severity: "error",
				Code:     "storyboard.duration_mismatch",
				Message:  fmt.Sprintf("标题写 %.1fs，正文写 %.1f 秒，必须一致", shot.declaredSeconds, shot.seconds),
				Line:     shot.line,
				Shot:     shot.title,
			})
		}
	}

	if shot.hasDeclared && shot.hasSeconds {
		if err := ValidateStoryboardSegmentTiming(StoryboardSegmentText(shot.title, shot.raw), opts.MinSeconds, opts.HardMaxSeconds, nil); err != nil {
			issues = append(issues, StoryboardIssue{Severity: "error", Code: "storyboard.timing", Message: err.Error(), Line: shot.line, Shot: shot.title})
		}
	}

	if shot.mentions == 0 {
		issues = append(issues, StoryboardIssue{
			Severity: "warning",
			Code:     "storyboard.no_mention",
			Message:  "这一段没有 @引用，请核对是否需要使用角色、场景或道具作为参考",
			Line:     shot.line,
			Shot:     shot.title,
		})
	}

	return issues
}

func parseStoryboardSeconds(value string) (float64, bool) {
	match := storyboardSecondsPattern.FindStringSubmatch(strings.TrimSpace(value))
	if match == nil {
		return 0, false
	}
	seconds, err := strconv.ParseFloat(match[1], 64)
	if err != nil {
		return 0, false
	}
	return seconds, true
}

// isStoryboardMetaHeading reports whether a level-2 heading is document furniture
// (overview, notes, statistics) rather than a shot. Such headings are still
// level 2, so the generator treats them as an extra shot.
func isStoryboardMetaHeading(title string) bool {
	for _, keyword := range []string{"总览", "说明", "备注", "统计", "目录", "汇总", "附录"} {
		if strings.Contains(title, keyword) {
			return true
		}
	}
	return false
}
