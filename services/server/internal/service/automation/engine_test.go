package automation

import (
	"context"
	"errors"
	"testing"
)

// fakeExecutor is the test double for the chain's side effects. It records the
// order of stage calls and can fail chosen items, which is exactly the surface
// the engine promises to isolate and resume.
type fakeExecutor struct {
	calls         []string
	extracted     []Entity
	shots         []Shot
	imageAssets   map[string][]string
	videoAssets   map[string][]string
	imageErr      error
	videoErr      error
	failingImages map[string]bool
}

func (fake *fakeExecutor) ExtractEntities(_ context.Context, target Target) ([]Entity, error) {
	fake.calls = append(fake.calls, string(StageExtractEntities))
	if len(fake.extracted) > 0 {
		return fake.extracted, nil
	}
	return target.Entities, nil
}

func (fake *fakeExecutor) GenerateImages(_ context.Context, _ Target, entities []Entity) (map[string][]string, error) {
	fake.calls = append(fake.calls, string(StageGenerateImages))
	if fake.imageErr != nil {
		return nil, fake.imageErr
	}
	produced := map[string][]string{}
	for _, entity := range entities {
		if fake.failingImages[entity.SectionID] {
			continue
		}
		if assets, ok := fake.imageAssets[entity.SectionID]; ok {
			produced[entity.SectionID] = assets
			continue
		}
		produced[entity.SectionID] = []string{"image-" + entity.SectionID}
	}
	return produced, nil
}

func (fake *fakeExecutor) BuildStoryboard(_ context.Context, _ Target, _ []Entity) ([]Shot, error) {
	fake.calls = append(fake.calls, string(StageBuildStoryboard))
	return fake.shots, nil
}

func (fake *fakeExecutor) GenerateVideos(_ context.Context, _ Target, shots []Shot) (map[string][]string, error) {
	fake.calls = append(fake.calls, string(StageGenerateVideos))
	if fake.videoErr != nil {
		return nil, fake.videoErr
	}
	produced := map[string][]string{}
	for _, shot := range shots {
		if assets, ok := fake.videoAssets[shot.SectionID]; ok {
			produced[shot.SectionID] = assets
			continue
		}
		produced[shot.SectionID] = []string{"video-" + shot.SectionID}
	}
	return produced, nil
}

func testTarget() Target {
	return Target{
		Catalog:    map[string]string{"character": "doc-characters", "prop": "doc-props"},
		ProjectID:  "project-1",
		Screenplay: "doc-screenplay",
		Entities: []Entity{
			{
				Category:   "character",
				DocumentID: "doc-characters",
				Prompt:     "少女，一身青衣，手持短刃，面向镜头站立",
				SectionID:  "section_qingli",
				Title:      "青璃",
			},
			{
				Category:   "prop",
				DocumentID: "doc-props",
				Prompt:     "栗褐色软皮钱袋，收口绳结，边缘磨损",
				SectionID:  "section_pouch",
				Title:      "钱袋",
			},
		},
		Shots: testShots(),
	}
}

func testShots() []Shot {
	return []Shot{
		{
			DocumentID:          "doc-storyboard",
			Prompt:              "prompt 1",
			ReferenceSectionIDs: []string{"section_qingli", "section_pouch"},
			SectionID:           "section_shot_01",
			ShotNumber:          1,
			Title:               "第 01 组",
		},
	}
}

func TestEngineRunsWholeChainInOrder(t *testing.T) {
	fake := &fakeExecutor{shots: testShots()}
	engine := NewEngine(fake, DefaultPolicy())

	run, err := engine.Start(context.Background(), "run-1", testTarget())
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}

	wantCalls := []string{
		string(StageExtractEntities),
		string(StageBuildStoryboard),
		string(StageGenerateImages),
		string(StageGenerateVideos),
	}
	if len(fake.calls) != len(wantCalls) {
		t.Fatalf("calls = %#v, want %#v", fake.calls, wantCalls)
	}
	for index, want := range wantCalls {
		if fake.calls[index] != want {
			t.Fatalf("call %d = %q, want %q", index, fake.calls[index], want)
		}
	}

	if run.Status != RunSucceeded {
		t.Fatalf("status = %q, want %q (summary %q)", run.Status, RunSucceeded, run.Summary())
	}
	if len(run.Steps) != 3 {
		t.Fatalf("steps = %d, want 3 (two images + one video)", len(run.Steps))
	}
	if got := run.StepsOf(StageGenerateImages); len(got) != 2 {
		t.Fatalf("image steps = %d, want 2", len(got))
	}
	if got := run.StepsOf(StageGenerateVideos); len(got) != 1 {
		t.Fatalf("video steps = %d, want 1", len(got))
	}
	if run.Submissions != 3 {
		t.Fatalf("submissions = %d, want 3", run.Submissions)
	}
}

func TestEngineIsolatesFailedItemsAndResumesOnlyThose(t *testing.T) {
	fake := &fakeExecutor{
		failingImages: map[string]bool{"section_pouch": true},
		shots:         testShots(),
	}
	engine := NewEngine(fake, DefaultPolicy())

	run, err := engine.Start(context.Background(), "run-1", testTarget())
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	if run.Status != RunPartial {
		t.Fatalf("status = %q, want %q", run.Status, RunPartial)
	}
	retryable := run.RetryableSteps()
	if len(retryable) != 2 || retryable[0].ItemID != "section_pouch" || retryable[1].Attempts != 0 {
		t.Fatalf("retryable = %#v, want only the pouch image", retryable)
	}

	fake.failingImages = map[string]bool{}
	fake.calls = nil
	resumed, err := engine.Resume(context.Background(), run, testTarget())
	if err != nil {
		t.Fatalf("Resume() error = %v", err)
	}
	if resumed.Status != RunSucceeded {
		t.Fatalf("resumed status = %q, want %q", resumed.Status, RunSucceeded)
	}
	for _, step := range resumed.StepsOf(StageGenerateImages) {
		if step.Status != StepSucceeded {
			t.Fatalf("image step %q status = %q, want succeeded", step.ItemID, step.Status)
		}
	}
}

func TestEngineNeverResubmitsFinishedStages(t *testing.T) {
	fake := &fakeExecutor{shots: testShots()}
	engine := NewEngine(fake, DefaultPolicy())

	run, err := engine.Start(context.Background(), "run-1", testTarget())
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	if run.Status != RunSucceeded {
		t.Fatalf("status = %q, want succeeded", run.Status)
	}

	fake.calls = nil
	again, err := engine.Resume(context.Background(), run, testTarget())
	if err != nil {
		t.Fatalf("Resume() error = %v", err)
	}
	if len(fake.calls) != 0 {
		t.Fatalf("calls after resuming a finished run = %#v, want none", fake.calls)
	}
	if again.Status != RunSucceeded {
		t.Fatalf("status = %q, want succeeded", again.Status)
	}
}

func TestEngineStopsBeforeExceedingMediaBudget(t *testing.T) {
	fake := &fakeExecutor{shots: testShots()}
	engine := NewEngine(fake, Policy{MaxAttempts: 1, MaxMediaSubmissions: 1})

	run, _ := engine.Start(context.Background(), "run-1", testTarget())
	if len(run.StepsOf(StageGenerateImages)) > 0 {
		if !hasStepError(run.StepsOf(StageGenerateImages), ErrBudgetExceeded.Error()) {
			t.Fatalf("steps = %#v, want budget error", run.StepsOf(StageGenerateImages))
		}
	}
	if run.Submissions > 1 {
		t.Fatalf("submissions = %d, want at most 1", run.Submissions)
	}
}

func TestEngineRejectsEntitiesWithoutAnchor(t *testing.T) {
	target := testTarget()
	target.Entities = []Entity{{Category: "character", DocumentID: "doc-characters", Title: "青璃"}}
	engine := NewEngine(&fakeExecutor{}, DefaultPolicy())

	run, err := engine.Start(context.Background(), "run-1", target)
	if !errors.Is(err, ErrInvalidTarget) {
		t.Fatalf("error = %v, want ErrInvalidTarget", err)
	}
	if run.Status != RunInvalid {
		t.Fatalf("status = %q, want %q", run.Status, RunInvalid)
	}
}

func TestEngineReportsStageFailuresWithoutLosingEarlierStages(t *testing.T) {
	fake := &fakeExecutor{imageErr: errors.New("provider down"), shots: testShots()}
	engine := NewEngine(fake, DefaultPolicy())

	run, err := engine.Start(context.Background(), "run-1", testTarget())
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	if got := run.StageStatus(StageGenerateImages); got != RunFailed {
		t.Fatalf("image stage = %q, want failed", got)
	}
	if got := run.StageStatus(StageGenerateVideos); got != RunFailed {
		t.Fatalf("video stage = %q, want blocked until reference images are ready", got)
	}
	if run.Status != RunPartial {
		t.Fatalf("status = %q, want partial", run.Status)
	}
	if summary := run.Summary(); summary == "" {
		t.Fatal("summary must not be empty")
	}
}

func hasStepError(steps []Step, message string) bool {
	for _, step := range steps {
		if step.Error == message {
			return true
		}
	}
	return false
}
