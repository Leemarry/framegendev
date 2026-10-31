package directorstage

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/services/server/internal/http/dto"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/textcompletion"
)

func TestGeneratePlanBuildsPromptAndNormalizes(t *testing.T) {
	var captured CompletionRequest
	service := NewService(func(_ context.Context, request CompletionRequest) (string, error) {
		captured = request
		return "```json\n" + `{
			"summary": "  宋明珠与母亲在餐桌前对峙。 ",
			"durationSeconds": 900,
			"scene": {"backgroundColor": "#aabbcc", "groundOpacity": 3},
			"characters": [
				{"name": "宋明珠", "bodyType": "女性素体", "color": "#ff0000", "position": [1, 0, 2], "pose": "站立"},
				{"name": "宋明珠", "bodyType": "unknown", "position": [2], "pose": "unknown", "scale": 9}
			],
			"props": [{"name": "餐桌", "geometry": "立方体", "position": [0, 0.4, 0], "scale": [2, 1, 1]}],
			"cameras": [
				{"name": "近景", "position": [0, 1.6, 3], "target": [0, 1, 0], "fov": 200},
				{"name": "全景", "position": [0, 1.8, 9], "fov": 5, "active": true}
			]
		}` + "\n```", nil
	})

	result, err := service.GeneratePlan(context.Background(), dto.DirectorStagePlanRequest{
		Prompt: "把机位压低一点",
		Storyboard: dto.DirectorStageStoryboard{
			HeadingText: "段02 10.5s | 嫦娥与首付",
			Markdown:    "宋明珠把茶杯推到桌子中央。",
		},
		ExistingScene: "角色：宋明珠 [female/stand]",
		Executor:      "codex",
	})
	if err != nil {
		t.Fatalf("GeneratePlan() error = %v", err)
	}

	if !strings.Contains(captured.Prompt, "段02 10.5s | 嫦娥与首付") ||
		!strings.Contains(captured.Prompt, "宋明珠把茶杯推到桌子中央。") ||
		!strings.Contains(captured.Prompt, "角色：宋明珠") ||
		!strings.Contains(captured.Prompt, "把机位压低一点") {
		t.Fatalf("prompt missing context:\n%s", captured.Prompt)
	}
	if !strings.Contains(captured.SystemInstruction, "只输出一个 JSON 对象") {
		t.Fatal("system instruction should enforce JSON output")
	}
	if captured.Executor != "codex" {
		t.Fatalf("executor = %q, want codex", captured.Executor)
	}

	if result.Summary != "宋明珠与母亲在餐桌前对峙。" {
		t.Fatalf("summary = %q", result.Summary)
	}
	if result.Plan.DurationSeconds == nil || *result.Plan.DurationSeconds != 600 {
		t.Fatalf("duration = %v, want clamped 600", result.Plan.DurationSeconds)
	}
	if result.Plan.Scene == nil || result.Plan.Scene.BackgroundColor != "#AABBCC" {
		t.Fatalf("scene = %#v", result.Plan.Scene)
	}
	if result.Plan.Scene.GroundOpacity == nil || *result.Plan.Scene.GroundOpacity != 1 {
		t.Fatalf("ground opacity = %v", result.Plan.Scene.GroundOpacity)
	}
	if len(result.Plan.Characters) != 2 {
		t.Fatalf("characters = %d, want 2", len(result.Plan.Characters))
	}
	first := result.Plan.Characters[0]
	if first.Name != "宋明珠" || first.BodyType != "female" || first.Pose != "stand" || first.Color != "#FF0000" {
		t.Fatalf("first character = %#v", first)
	}
	second := result.Plan.Characters[1]
	if second.Name != "宋明珠 2" || second.BodyType != "" || second.Pose != "" {
		t.Fatalf("second character = %#v", second)
	}
	if second.Scale == nil || *second.Scale != 3 {
		t.Fatalf("second scale = %v, want 3", second.Scale)
	}
	if len(second.Position) != 3 {
		t.Fatalf("second position = %#v, want 3 values", second.Position)
	}
	if len(result.Plan.Props) != 1 || result.Plan.Props[0].Geometry != "box" {
		t.Fatalf("props = %#v", result.Plan.Props)
	}
	if len(result.Plan.Cameras) != 2 {
		t.Fatalf("cameras = %d, want 2", len(result.Plan.Cameras))
	}
	if result.Plan.Cameras[0].FOV == nil || *result.Plan.Cameras[0].FOV != 120 {
		t.Fatalf("first fov = %v, want 120", result.Plan.Cameras[0].FOV)
	}
	if result.Plan.Cameras[1].FOV == nil || *result.Plan.Cameras[1].FOV != 10 {
		t.Fatalf("second fov = %v, want 10", result.Plan.Cameras[1].FOV)
	}
	if !result.Plan.Cameras[1].Active || result.Plan.Cameras[0].Active {
		t.Fatalf("active camera = %#v", result.Plan.Cameras)
	}
}

func TestGeneratePlanRequiresPromptOrStoryboard(t *testing.T) {
	service := NewService(func(context.Context, CompletionRequest) (string, error) {
		t.Fatal("completer should not run")
		return "", nil
	})
	_, err := service.GeneratePlan(context.Background(), dto.DirectorStagePlanRequest{})
	if !errors.Is(err, ErrInvalidRequest) {
		t.Fatalf("error = %v, want ErrInvalidRequest", err)
	}
}

func TestGeneratePlanRejectsUnknownExecutor(t *testing.T) {
	called := false
	service := NewService(func(context.Context, CompletionRequest) (string, error) {
		called = true
		return `{"characters":[{"name":"角色1"}]}`, nil
	})
	_, err := service.GeneratePlan(context.Background(), dto.DirectorStagePlanRequest{
		Prompt:   "搭建",
		Executor: "bogus",
	})
	if !errors.Is(err, ErrInvalidRequest) {
		t.Fatalf("error = %v, want ErrInvalidRequest", err)
	}
	if called {
		t.Fatal("completer should not run for an invalid executor")
	}
}

func TestGeneratePlanFallsBackToPlainTextForLongMarkdown(t *testing.T) {
	var captured CompletionRequest
	service := NewService(func(_ context.Context, request CompletionRequest) (string, error) {
		captured = request
		return `{"characters":[{"name":"角色1"}]}`, nil
	})

	_, err := service.GeneratePlan(context.Background(), dto.DirectorStagePlanRequest{
		Storyboard: dto.DirectorStageStoryboard{
			HeadingText: "段01",
			Markdown:    strings.Repeat("长", maxStoryboardRunes+1),
			PlainText:   "短分镜正文",
		},
	})
	if err != nil {
		t.Fatalf("GeneratePlan() error = %v", err)
	}
	if !strings.Contains(captured.Prompt, "短分镜正文") {
		t.Fatalf("prompt did not fall back to plain text:\n%s", captured.Prompt)
	}
}

func TestGeneratePlanRejectsUnusableOutput(t *testing.T) {
	tests := []struct {
		name string
		text string
	}{
		{name: "no json", text: "我帮你搭好了"},
		{name: "broken json", text: `{"characters": [`},
		{name: "empty plan", text: `{"summary":"空场景","characters":[],"props":[],"cameras":[]}`},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			service := NewService(func(context.Context, CompletionRequest) (string, error) {
				return test.text, nil
			})
			_, err := service.GeneratePlan(context.Background(), dto.DirectorStagePlanRequest{Prompt: "搭建"})
			if !errors.Is(err, ErrInvalidPlan) {
				t.Fatalf("error = %v, want ErrInvalidPlan", err)
			}
		})
	}
}

func TestGeneratePlanMapsCompletionFailures(t *testing.T) {
	tests := []struct {
		name   string
		err    error
		target error
	}{
		{
			name:   "unavailable",
			err:    fmt.Errorf("%w: no route", textcompletion.ErrUnavailable),
			target: ErrModelUnavailable,
		},
		{
			name:   "timeout",
			err:    context.DeadlineExceeded,
			target: ErrModelTimeout,
		},
		{
			name:   "provider",
			err:    errors.New("upstream 500"),
			target: ErrModelFailed,
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			service := NewService(func(context.Context, CompletionRequest) (string, error) {
				return "", test.err
			})
			_, err := service.GeneratePlan(context.Background(), dto.DirectorStagePlanRequest{Prompt: "搭建"})
			if !errors.Is(err, test.target) {
				t.Fatalf("error = %v, want %v", err, test.target)
			}
		})
	}
}

func TestParsePlanPreservesOmittedFields(t *testing.T) {
	plan, summary, err := parsePlan(`{
		"summary": "只有机位",
		"characters": [{"name": "角色1"}],
		"props": [{"name": "桌子"}],
		"cameras": [{"name": "主机位"}]
	}`)
	if err != nil {
		t.Fatalf("parsePlan() error = %v", err)
	}
	if summary != "只有机位" {
		t.Fatalf("summary = %q", summary)
	}
	camera := plan.Cameras[0]
	if len(camera.Position) != 0 || len(camera.Target) != 0 || camera.FOV != nil || camera.Active {
		t.Fatalf("omitted camera fields should stay omitted: %#v", camera)
	}
	character := plan.Characters[0]
	if len(character.Position) != 0 ||
		len(character.Rotation) != 0 ||
		character.Scale != nil ||
		character.BodyType != "" ||
		character.Pose != "" {
		t.Fatalf("omitted character fields should stay omitted: %#v", character)
	}
	prop := plan.Props[0]
	if len(prop.Position) != 0 || len(prop.Scale) != 0 || prop.Geometry != "" {
		t.Fatalf("omitted prop fields should stay omitted: %#v", prop)
	}
}

func TestParseAnimationKeyframes(t *testing.T) {
	plan, _, err := parsePlan(`{"characters":[{"name":"小明","keyframes":[{"time":0,"position":[0,0,0],"pose":"站立"},{"time":2,"position":[99,0,0],"pose":"行走"},{"time":-1,"pose":"walk"}]}],"cameras":[{"name":"主机位","keyframes":[{"time":2,"position":[0,1,3],"fov":200}]}]}`)
	if err != nil {
		t.Fatal(err)
	}
	frames := plan.Characters[0].Keyframes
	if len(frames) != 2 || frames[1].Pose != "walk" || frames[1].Position[0] != 20 {
		t.Fatalf("character frames: %#v", frames)
	}
	camera := plan.Cameras[0].Keyframes
	if len(camera) != 1 || camera[0].FOV == nil || *camera[0].FOV != 120 {
		t.Fatalf("camera frames: %#v", camera)
	}
}

func TestNormalizeOppositeWalkingPose(t *testing.T) {
	plan, _, err := parsePlan(`{"characters":[{"name":"小明","keyframes":[{"time":0,"pose":"walk"},{"time":0.5,"pose":"walk-opposite"}]}]}`)
	if err != nil {
		t.Fatal(err)
	}
	if len(plan.Characters[0].Keyframes) != 2 || plan.Characters[0].Keyframes[1].Pose != "walk-opposite" {
		t.Fatalf("keyframes: %#v", plan.Characters[0].Keyframes)
	}
}
