package promptpack

import (
	"context"
	"errors"
	"strings"
	"testing"

	instructionpack "github.com/mediago-dev/mediago-drama/packages/instructions/pkg/pack"
)

func TestBuiltinSkillToggleKeepsExternalPriorityAndSurvivesReseed(t *testing.T) {
	ctx := context.Background()
	store := newTestService(t)
	original, err := store.GetPackContents(ctx, DefaultPackID)
	if err != nil {
		t.Fatal(err)
	}
	external := Pack{ID: "custom-creative-kit", Name: "自定义创作", Runtime: RuntimePolicy{
		Priority: 150, Overrides: map[string]string{"screenplay-writer": "my-writer"},
		DependsOn: []string{"builtin/image-generation"},
	}}
	entry := Entry{Kind: instructionpack.KindSkill, Slug: "my-writer", Name: "my-writer", Description: "writer", Body: "external writer"}
	if _, err := store.ImportSkillEntries(ctx, external, []Entry{entry}); err != nil {
		t.Fatal(err)
	}
	if _, err := store.SetBuiltinSkillEnabled(ctx, "screenplay-writer", false); err != nil {
		t.Fatal(err)
	}
	winner, err := store.GetEntry(ctx, instructionpack.KindSkill, "screenplay-writer")
	if err != nil || winner.PackID != external.ID || !strings.Contains(winner.Body, "external writer") {
		t.Fatalf("external alias lost: %#v, %v", winner, err)
	}
	if _, err := store.SetBuiltinSkillEnabled(ctx, "image-generation", false); err != nil {
		t.Fatal(err)
	}
	if _, err := store.GetEntry(ctx, instructionpack.KindSkill, "image-generation"); !errors.Is(err, ErrEntryNotFound) {
		t.Fatalf("disabled dependency remains callable: %v", err)
	}
	if _, err := store.GetEntry(ctx, instructionpack.KindSkill, "screenplay-writer"); err != nil {
		t.Fatalf("disabled dependency blocked unrelated external capability: %v", err)
	}
	store.seeded = false
	pack, err := store.GetPack(ctx, DefaultPackID)
	if err != nil || len(pack.Runtime.DisabledSkills) != 2 {
		t.Fatalf("disabled state lost on reseed: %#v, %v", pack.Runtime, err)
	}
	after, err := store.GetPackContents(ctx, DefaultPackID)
	if err != nil || after.Revision != original.Revision {
		t.Fatalf("builtin entries changed: %q vs %q, %v", original.Revision, after.Revision, err)
	}
	if _, err := store.SetEnabled(ctx, external.ID, false); err != nil {
		t.Fatal(err)
	}
	if _, err := store.GetEntry(ctx, instructionpack.KindSkill, "screenplay-writer"); !errors.Is(err, ErrEntryNotFound) {
		t.Fatalf("disabled default should not be selected as fallback: %v", err)
	}
	if _, err := store.SetBuiltinSkillEnabled(ctx, "screenplay-writer", true); err != nil {
		t.Fatal(err)
	}
	winner, err = store.GetEntry(ctx, instructionpack.KindSkill, "screenplay-writer")
	if err != nil || winner.PackID != DefaultPackID {
		t.Fatalf("default did not recover: %#v, %v", winner, err)
	}
}

func TestBuiltinSkillTogglePreservesUnknownPolicyAndRejectsMissingSkill(t *testing.T) {
	ctx := context.Background()
	store := newTestService(t)
	if _, err := store.GetPack(ctx, DefaultPackID); err != nil {
		t.Fatal(err)
	}
	if err := store.repo.SetPackRuntimePolicy(DefaultPackID, `{"futureConfig":{"opaque":42}}`); err != nil {
		t.Fatal(err)
	}
	if _, err := store.SetBuiltinSkillEnabled(ctx, "missing-skill", false); !errors.Is(err, ErrEntryNotFound) {
		t.Fatalf("missing skill: %v", err)
	}
	if _, err := store.SetBuiltinSkillEnabled(ctx, "novel-writer", false); err != nil {
		t.Fatal(err)
	}
	model, err := store.repo.GetPack(DefaultPackID)
	if err != nil || !strings.Contains(model.RuntimePolicy, `"futureConfig":{"opaque":42}`) {
		t.Fatalf("unknown policy data lost: %q, %v", model.RuntimePolicy, err)
	}
}

func TestEachBuiltinSkillCanBeDisabledAndRestored(t *testing.T) {
	ctx := context.Background()
	store := newTestService(t)
	contents, err := store.GetPackContents(ctx, DefaultPackID)
	if err != nil {
		t.Fatal(err)
	}
	count := 0
	for _, entry := range contents.Entries {
		if entry.Kind != instructionpack.KindSkill {
			continue
		}
		count++
		if _, err := store.SetBuiltinSkillEnabled(ctx, entry.Slug, false); err != nil {
			t.Fatalf("disable %s: %v", entry.Slug, err)
		}
		if _, err := store.GetEntry(ctx, instructionpack.KindSkill, entry.Slug); !errors.Is(err, ErrEntryNotFound) {
			t.Fatalf("%s is still callable: %v", entry.Slug, err)
		}
		if _, err := store.SetBuiltinSkillEnabled(ctx, entry.Slug, true); err != nil {
			t.Fatalf("restore %s: %v", entry.Slug, err)
		}
		if restored, err := store.GetEntry(ctx, instructionpack.KindSkill, entry.Slug); err != nil || restored.Body != entry.Body {
			t.Fatalf("restore %s: %#v, %v", entry.Slug, restored, err)
		}
	}
	if count == 0 {
		t.Fatal("no default skills tested")
	}
}

func TestArbitraryExternalPackOutranksBuiltinWithoutNameMatching(t *testing.T) {
	ctx := context.Background()
	store := newTestService(t)
	if _, err := store.GetPack(ctx, DefaultPackID); err != nil {
		t.Fatal(err)
	}
	if err := store.repo.SetPackRuntimePolicy(DefaultPackID, `{"priority":1000}`); err != nil {
		t.Fatal(err)
	}
	p := Pack{ID: "user-chosen-label", Name: "完全自定义", Runtime: RuntimePolicy{Overrides: map[string]string{"storyboard-writer": "my-shot-design"}}}
	e := Entry{Kind: instructionpack.KindSkill, Slug: "my-shot-design", Name: "my-shot-design", Description: "custom", Body: "custom"}
	if _, err := store.ImportSkillEntries(ctx, p, []Entry{e}); err != nil {
		t.Fatal(err)
	}
	item, err := store.GetEntry(ctx, instructionpack.KindSkill, "storyboard-writer")
	if err != nil || item.PackID != p.ID {
		t.Fatalf("external pack did not win: %#v, %v", item, err)
	}
}
