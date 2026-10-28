package automation

import (
	"context"
	"errors"
	"testing"
)

func TestUnknownSubmissionCannotBePaidAgainOnResume(t *testing.T) {
	fake := &fakeExecutor{imageErr: ErrSubmissionUncertain, shots: testShots()}
	engine := NewEngine(fake, DefaultPolicy())
	run, err := engine.Start(context.Background(), "unknown", testTarget())
	if err != nil {
		t.Fatal(err)
	}
	if run.StepsOf(StageGenerateImages)[0].Status != StepUncertain {
		t.Fatal("unknown submission labeled as definite failure")
	}
	before := len(fake.calls)
	_, err = engine.Resume(context.Background(), run, testTarget())
	if !errors.Is(err, ErrSubmissionUncertain) || len(fake.calls) != before {
		t.Fatalf("duplicate submission: %v calls=%v", err, fake.calls)
	}
}
