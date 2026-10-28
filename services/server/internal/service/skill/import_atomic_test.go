package skill

import (
	"context"
	"testing"
)

func TestImportArchiveIsolationRollbackAndHotRead(t *testing.T) {
	r := newImportTestRegistry(t)
	ctx := context.Background()
	original, err := r.Get(ctx, "screenplay-writer")
	if err != nil {
		t.Fatal(err)
	}
	makeZip := func(body string, manifest string) []byte {
		return buildPackZip(t, map[string]string{"manifest.json": manifest, "skills/screenplay-writer/SKILL.md": body})
	}
	manifest := "{\"name\":\"test-plus\",\"version\":\"2\",\"runtime\":{\"priority\":200,\"dependsOn\":[\"builtin/auto-mention-resolver\"]}}"
	if _, err := r.ImportArchive(ctx, makeZip(testSkillMarkdown("screenplay-writer", "Plus"), manifest)); err != nil {
		t.Fatal(err)
	}
	got, _ := r.Get(ctx, "screenplay-writer")
	if got.PackID == original.PackID || got.Title != "Plus" {
		t.Fatal("override not visible")
	}
	if _, err := r.ImportArchive(ctx, makeZip(testSkillMarkdown("screenplay-writer", "New"), manifest)); err != nil {
		t.Fatal(err)
	}
	got, _ = r.Get(ctx, "screenplay-writer")
	if got.Title != "New" {
		t.Fatal("update not visible")
	}
	if _, err := r.ImportArchive(ctx, makeZip("broken", manifest)); err == nil {
		t.Fatal("invalid skill accepted")
	}
	got, _ = r.Get(ctx, "screenplay-writer")
	if got.Title != "New" {
		t.Fatal("rollback lost previous content")
	}
	if _, err := r.Get(ctx, "auto-mention-resolver"); err != nil {
		t.Fatal("default dependency missing")
	}
}
