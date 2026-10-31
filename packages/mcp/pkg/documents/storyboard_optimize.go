package documents

import (
	"strings"
	"unicode/utf8"
)

// The storyboard optimization contract uses the segment's own field lines to
// keep continuity context and snapshots readable. These helpers only parse
// fields and titles; they never rewrite a segment. The optimizer's output is
// applied as-is so its own built-in rules stay authoritative.

// storyboardKnownFields mirrors the field contract in
// skillpack/drama-plus/references/format-contract.md: the six per-shot fields
// plus the segment-level continuity fields. Parsing only these names avoids
// mistaking prose such as "她说：..." for a field line.
var storyboardKnownFields = map[string]struct{}{
	"景别":   {},
	"视角":   {},
	"运镜":   {},
	"时长":   {},
	"动作":   {},
	"台词":   {},
	"场景":   {},
	"空间锚点": {},
	"在场角色": {},
	"画外声音": {},
	"空间起点": {},
	"道具起点": {},
	"衔接":   {},
	"空间终点": {},
	"道具终点": {},
	"画幅":   {},
	"光线":   {},
	"参考用途": {},
}

type storyboardFieldLine struct {
	name  string
	value string
}

// StoryboardFieldValue returns the value of one field line in a storyboard
// segment. It accepts both "景别：近景" and "- 景别：近景" and only recognizes
// the documented field names, so ordinary prose containing a colon is ignored.
func StoryboardFieldValue(segment, name string) (string, bool) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", false
	}
	for _, field := range parseStoryboardFieldLines(segment) {
		if field.name == name {
			return field.value, true
		}
	}
	return "", false
}

// IsStoryboardSegmentTitle reports whether a document section title is a
// storyboard generation segment ("镜02 4s｜..." or "段01 8s｜..."). Overview and
// notes sections do not match.
func IsStoryboardSegmentTitle(title string) bool {
	title = strings.TrimSpace(title)
	title = strings.TrimLeft(title, "#")
	title = strings.TrimSpace(title)
	return storyboardShotTitle.MatchString(title)
}

func parseStoryboardFieldLines(text string) []storyboardFieldLine {
	lines := strings.Split(text, "\n")
	fields := make([]storyboardFieldLine, 0, len(lines))
	for _, line := range lines {
		trimmed := strings.TrimSpace(strings.TrimSuffix(line, "\r"))
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		colon := strings.IndexAny(trimmed, "：:")
		if colon <= 0 {
			continue
		}
		separator, size := utf8.DecodeRuneInString(trimmed[colon:])
		if separator != '：' && separator != ':' {
			continue
		}
		name := strings.TrimSpace(trimmed[:colon])
		name = strings.TrimSpace(strings.TrimLeft(name, "-*+ \t"))
		if _, ok := storyboardKnownFields[name]; !ok {
			continue
		}
		fields = append(fields, storyboardFieldLine{
			name:  name,
			value: strings.TrimSpace(trimmed[colon+size:]),
		})
	}
	return fields
}
