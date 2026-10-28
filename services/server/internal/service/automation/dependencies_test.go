package automation

import (
	"context"
	"slices"
	"testing"
)

type recordingExecutor struct {
	fakeExecutor
	batches [][]Entity
}

func (e *recordingExecutor) GenerateImages(ctx context.Context, t Target, entities []Entity) (map[string][]string, error) {
	e.batches = append(e.batches, append([]Entity(nil), entities...))
	return e.fakeExecutor.GenerateImages(ctx, t, entities)
}
func TestIdentityDependencyOrderAndResumeBudget(t *testing.T) {
	target := testTarget()
	target.Entities[1].ReferenceSectionIDs = []string{target.Entities[0].SectionID}
	fake := &recordingExecutor{fakeExecutor: fakeExecutor{shots: testShots(), failingImages: map[string]bool{target.Entities[0].SectionID: true}}}
	engine := NewEngine(fake, Policy{MaxMediaSubmissions: 5, MaxAttempts: 1})
	run, err := engine.Start(context.Background(), "identity", target)
	if err != nil {
		t.Fatal(err)
	}
	if len(fake.batches) != 1 || len(fake.batches[0]) != 1 || run.Submissions != 1 {
		t.Fatalf("spent on dependent: %#v %d", fake.batches, run.Submissions)
	}
	if slices.Contains(fake.calls, string(StageGenerateVideos)) {
		t.Fatal("video generated with missing references")
	}
	fake.failingImages = nil
	fake.calls = nil
	resumed, err := engine.Resume(context.Background(), run, target)
	if err != nil {
		t.Fatal(err)
	}
	if resumed.Status != RunSucceeded || resumed.Submissions != 4 {
		t.Fatalf("resume=%#v", resumed)
	}
	if slices.Contains(fake.calls, string(StageExtractEntities)) || slices.Contains(fake.calls, string(StageBuildStoryboard)) {
		t.Fatal("resume overwrote text")
	}
	if len(fake.batches) != 3 || fake.batches[2][0].SectionID != target.Entities[1].SectionID {
		t.Fatal("dependent did not wait for base")
	}
}
func TestDependencyCycleRejectedBeforeWriting(t *testing.T) {
	target := testTarget()
	target.Entities[0].ReferenceSectionIDs = []string{target.Entities[1].SectionID}
	target.Entities[1].ReferenceSectionIDs = []string{target.Entities[0].SectionID}
	fake := &fakeExecutor{}
	_, err := NewEngine(fake, DefaultPolicy()).Start(context.Background(), "cycle", target)
	if err == nil || len(fake.calls) != 0 {
		t.Fatalf("err=%v calls=%v", err, fake.calls)
	}
}
