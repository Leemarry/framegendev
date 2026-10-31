package documents

import (
	"encoding/json"
	"os"
	"regexp"
	"testing"
)

func TestPlusTimingMatchesSkillContract(t *testing.T) {
	source, err := os.ReadFile("../../../../skillpack/drama-plus/references/format-contract.md")
	if err != nil {
		t.Fatal(err)
	}
	block := regexp.MustCompile(`(?s)<!-- drama-rules -->\s*~~~json\s*(.*?)\s*~~~`).FindSubmatch(source)
	if block == nil {
		t.Fatal("missing skill contract rules")
	}
	var rules struct {
		Segment struct {
			Min int `json:"min"`
			Max int `json:"max"`
		} `json:"segment"`
	}
	if err := json.Unmarshal(block[1], &rules); err != nil {
		t.Fatal(err)
	}
	if rules.Segment.Min != PlusSegmentMinSeconds || rules.Segment.Max != PlusSegmentMaxSeconds {
		t.Fatalf("Go timing limits differ from skill contract: %+v", rules.Segment)
	}
}
