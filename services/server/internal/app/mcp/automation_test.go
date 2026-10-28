package mcp

import (
	"context"
	"strings"
	"testing"

	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/automation"
)

func TestServerOriginStripsBridgePath(t *testing.T) {
	tests := []struct {
		name      string
		bridgeURL string
		want      string
	}{
		{name: "bridge path is dropped", bridgeURL: "http://127.0.0.1:8090/api/v1/internal/agent/spawn", want: "http://127.0.0.1:8090"},
		{name: "https keeps scheme", bridgeURL: " https://drama.example.com/x ", want: "https://drama.example.com"},
		{name: "empty stays empty", bridgeURL: "", want: ""},
		{name: "relative is refused", bridgeURL: "/api/v1/internal/agent/spawn", want: ""},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := serverOrigin(test.bridgeURL); got != test.want {
				t.Fatalf("serverOrigin(%q) = %q, want %q", test.bridgeURL, got, test.want)
			}
		})
	}
}

func TestAutomationTargetMapsEntitiesAndShots(t *testing.T) {
	input := mediamcp.RunAutomationInput{
		ScreenplayDocumentID: "doc-script",
		Catalog:              map[string]string{"character": "doc-characters"},
		Entities: []mediamcp.AutomationEntity{{
			Category:   "character",
			DocumentID: "doc-characters",
			SectionID:  "section_qingli",
			Title:      "秦理",
			Prompt:     "冷面女主，短发，深蓝风衣",
		}},
		Shots: []mediamcp.AutomationShot{{
			DocumentID:          "doc-storyboard",
			SectionID:           "section_shot_1",
			ShotNumber:          1,
			Title:               "E1-1 开场",
			Prompt:              "雨夜街头，推镜",
			ReferenceSectionIDs: []string{"section_qingli"},
		}},
	}

	target := automationTarget(input, "project-1")

	if target.ProjectID != "project-1" {
		t.Fatalf("project id = %q", target.ProjectID)
	}
	if target.Screenplay != "doc-script" {
		t.Fatalf("screenplay = %q", target.Screenplay)
	}
	if len(target.Entities) != 1 || target.Entities[0].SectionID != "section_qingli" {
		t.Fatalf("entities = %#v", target.Entities)
	}
	if len(target.Shots) != 1 || target.Shots[0].ShotNumber != 1 {
		t.Fatalf("shots = %#v", target.Shots)
	}
	if err := target.Validate(); err != nil {
		t.Fatalf("mapped target must be valid: %v", err)
	}
}

func TestRunAutomationRefusesWithoutBaseURL(t *testing.T) {
	adapter := NewAdapter(nil, nil)
	_, err := adapter.RunAutomation(context.Background(), "project-1", mediamcp.RunAutomationInput{})
	if err == nil || !strings.Contains(err.Error(), "base URL") {
		t.Fatalf("err = %v, want automation base URL error", err)
	}
}

func TestRunAutomationRefusesMissingRouteID(t *testing.T) {
	adapter := NewAdapter(nil, nil)
	adapter.SetAutomationBaseURL("http://127.0.0.1:8090")
	_, err := adapter.RunAutomation(context.Background(), "project-1", mediamcp.RunAutomationInput{
		ScreenplayDocumentID: "doc-script",
		Catalog:              map[string]string{"character": "doc-characters"},
		Entities: []mediamcp.AutomationEntity{{
			Category:   "character",
			DocumentID: "doc-characters",
			SectionID:  "section_qingli",
			Title:      "秦理",
			Prompt:     "冷面女主",
		}},
	})
	if err == nil || !strings.Contains(err.Error(), "routeId") {
		t.Fatalf("err = %v, want missing routeId error", err)
	}
}

func TestAutomationOutputCountsStages(t *testing.T) {
	adapter := NewAdapter(nil, nil)
	adapter.SetAutomationBaseURL("http://127.0.0.1:8090")
	run := automation.Run{
		ID:        "run-1",
		ProjectID: "project-1",
		Status:    automation.RunPartial,
		Steps: []automation.Step{
			{Stage: automation.StageGenerateImages, Title: "秦理", Status: automation.StepSucceeded, AssetIDs: []string{"asset-1"}},
			{Stage: automation.StageGenerateImages, Title: "巷口", Status: automation.StepFailed, Error: "provider timeout"},
			{Stage: automation.StageGenerateVideos, Title: "E1-1", Status: automation.StepQueued},
		},
		Submissions: 2,
	}
	adapter.automationRuns.put(run, automation.Target{ProjectID: "project-1"}, automation.MediaSettings{}, automation.DefaultPolicy())

	output, err := adapter.GetAutomationRun(context.Background(), "project-1", mediamcp.AutomationRunInput{RunID: "run-1"})
	if err != nil {
		t.Fatalf("reading run: %v", err)
	}
	if output.Status != string(automation.RunPartial) {
		t.Fatalf("status = %q", output.Status)
	}
	if output.Submissions != 2 {
		t.Fatalf("submissions = %d", output.Submissions)
	}
	if len(output.Stages) != len(automation.PipelineStages) {
		t.Fatalf("stages = %d, want %d", len(output.Stages), len(automation.PipelineStages))
	}
	var images mediamcp.AutomationStageOutput
	for _, stage := range output.Stages {
		if stage.Stage == string(automation.StageGenerateImages) {
			images = stage
		}
	}
	if images.Succeeded != 1 || images.Failed != 1 {
		t.Fatalf("image stage = %#v, want 1 succeeded / 1 failed", images)
	}
	if len(images.Items) != 2 || images.Items[1].Error != "provider timeout" {
		t.Fatalf("image items = %#v", images.Items)
	}
}

func TestGetAutomationRunUnknownRunFails(t *testing.T) {
	adapter := NewAdapter(nil, nil)
	if _, err := adapter.GetAutomationRun(context.Background(), "project-1", mediamcp.AutomationRunInput{RunID: "missing"}); err == nil {
		t.Fatal("expected an error for an unknown run id")
	}
}
