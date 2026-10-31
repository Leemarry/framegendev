package documents

import (
	"strings"
	"testing"
)

func TestStoryboardSegmentTiming(t *testing.T) {
	cases := []struct {
		name, text string
		request    float64
		valid      bool
	}{
		{"fractional total", "## 段01 10.5s｜桌\n时长：10.5秒\n镜头1（0–10.5秒，中景）", 10, false},
		{"fractional cuts", "## 段01 10s｜桌\n时长：10秒\n镜头1（0–4.5秒，中景）\n镜头2（4.5–10秒，中景）", 10, true},
		{"gap", "## 段01 10s｜桌\n时长：10秒\n镜头1（0–4秒，中景）\n镜头2（5–10秒，中景）", 10, false},
		{"request mismatch", "## 段01 10s｜桌\n时长：10秒", 11, false},
		{"end mismatch", "## 段01 10s｜桌\n时长：10秒\n镜头1（0–9秒，中景）", 10, false},
		{"outside contract", "## 段01 16s｜桌\n时长：16秒", 16, false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			err := ValidateStoryboardSegmentTiming(c.text, PlusSegmentMinSeconds, PlusSegmentMaxSeconds, &c.request)
			if (err == nil) != c.valid {
				t.Fatalf("error = %v", err)
			}
		})
	}
}

func TestStoryboardSegmentTimingErrorsExplainTheFix(t *testing.T) {
	t.Run("missing duration", func(t *testing.T) {
		err := ValidateStoryboardSegmentTiming("## 镜02 4s｜风铃响·她进门\n景别：中景", PlusSegmentMinSeconds, PlusSegmentMaxSeconds, nil)
		if err == nil {
			t.Fatal("error = nil, want missing duration error")
		}
		if !strings.Contains(err.Error(), "单独一行") || !strings.Contains(err.Error(), "时长：4秒") {
			t.Fatalf("error = %q, want actionable duration hint", err)
		}
	})

	t.Run("missing heading", func(t *testing.T) {
		err := ValidateStoryboardSegmentTiming("景别：中景\n时长：4秒", PlusSegmentMinSeconds, PlusSegmentMaxSeconds, nil)
		if err == nil {
			t.Fatal("error = nil, want missing heading error")
		}
		if !strings.Contains(err.Error(), "段标题") || !strings.Contains(err.Error(), "镜02 4s") {
			t.Fatalf("error = %q, want heading example", err)
		}
	})
}
