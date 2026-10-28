package promptpack

import (
	"context"
	"errors"
	instructionpack "github.com/mediago-dev/mediago-drama/packages/instructions/pkg/pack"
	"testing"
)

func TestSkillImportIsolationAndResolution(t *testing.T) {
	ctx := context.Background()
	s := newTestService(t)
	original, err := s.GetEntry(ctx, instructionpack.KindSkill, "auto-mention-resolver")
	if err != nil {
		t.Fatal(err)
	}
	plus := Pack{ID: "plus-test", Name: "Plus", Version: "1", Runtime: RuntimePolicy{Priority: 200, DependsOn: []string{"builtin/auto-mention-resolver"}}}
	e := Entry{Kind: instructionpack.KindSkill, Slug: "screenplay-writer", Name: "screenplay-writer", Description: "Plus writer", Body: "plus"}
	if _, err = s.ImportSkillEntries(ctx, plus, []Entry{e}); err != nil {
		t.Fatal(err)
	}
	got, _ := s.GetEntry(ctx, instructionpack.KindSkill, e.Slug)
	if got.PackID != plus.ID {
		t.Fatalf("winner=%s", got.PackID)
	}
	dependency, _ := s.GetEntry(ctx, instructionpack.KindSkill, original.Slug)
	if dependency.Body != original.Body {
		t.Fatal("default dependency changed")
	}
	if _, err = s.SetEnabled(ctx, DefaultPackID, false); err == nil {
		t.Fatal("disabled active dependency")
	}
	if _, err = s.SetEnabled(ctx, plus.ID, false); err != nil {
		t.Fatal(err)
	}
	got, _ = s.GetEntry(ctx, instructionpack.KindSkill, e.Slug)
	if got.PackID != DefaultPackID {
		t.Fatal("default did not restore")
	}
	if _, err = s.SetEnabled(ctx, plus.ID, true); err != nil {
		t.Fatal(err)
	}
	e.Body = "hot reload"
	if _, err = s.ImportSkillEntries(ctx, plus, []Entry{e}); err != nil {
		t.Fatal(err)
	}
	got, _ = s.GetEntry(ctx, instructionpack.KindSkill, e.Slug)
	if got.Body != "hot reload\n" {
		t.Fatalf("body=%q", got.Body)
	}
	other := plus
	other.ID = "other-test"
	e.Body = "wrong"
	if _, err = s.ImportSkillEntries(ctx, other, []Entry{e}); !errors.Is(err, ErrPackConflict) {
		t.Fatalf("conflict=%v", err)
	}
	got, _ = s.GetEntry(ctx, instructionpack.KindSkill, e.Slug)
	if got.PackID != plus.ID || got.Body != "hot reload\n" {
		t.Fatal("failed import mutated active skill")
	}
	if _, err = s.GetPack(ctx, other.ID); !errors.Is(err, ErrPackNotFound) {
		t.Fatal("failed import persisted pack")
	}
}
func TestSkillAliasesAndDependencyFailure(t *testing.T) {
	ctx := context.Background()
	s := newTestService(t)
	p := Pack{ID: "alias-test", Name: "Plus", Version: "1", Runtime: RuntimePolicy{Priority: 200, Overrides: map[string]string{"storyboard-writer": "plus-board"}, DependsOn: []string{"builtin/auto-mention-resolver"}}}
	e := Entry{Kind: instructionpack.KindSkill, Slug: "plus-board", Name: "plus-board", Description: "Plus", Body: "Plus body"}
	if _, err := s.ImportSkillEntries(ctx, p, []Entry{e}); err != nil {
		t.Fatal(err)
	}
	got, err := s.GetEntry(ctx, instructionpack.KindSkill, "storyboard-writer")
	if err != nil || got.PackID != p.ID || got.Body != "Plus body\n" {
		t.Fatalf("alias=%#v err=%v", got, err)
	}
	p.Runtime.DependsOn = []string{"builtin/does-not-exist"}
	e.Body = "invalid"
	if _, err := s.ImportSkillEntries(ctx, p, []Entry{e}); err == nil {
		t.Fatal("missing dependency accepted")
	}
	got, _ = s.GetEntry(ctx, instructionpack.KindSkill, "storyboard-writer")
	if got.Body != "Plus body\n" {
		t.Fatal("atomic rollback failed")
	}
}
