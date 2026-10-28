package skill

import (
	"context"
	"os"
	"strings"
	"testing"
)

func TestImportBuiltPlusArchive(t *testing.T) {
	path := os.Getenv("SKILLPACK_TEST_ZIP")
	if path == "" {
		t.Skip("set SKILLPACK_TEST_ZIP to test the release artifact")
	}
	archive, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	registry := newImportTestRegistry(t)
	ctx := context.Background()
	if _, err := registry.ImportArchive(ctx, archive); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"storyboard-writer", "screenplay-writer", "character-writer", "document-automation"} {
		skill, err := registry.Get(ctx, name)
		if err != nil {
			t.Fatal(err)
		}
		if skill.PackID != "drama-plus" || !strings.Contains(skill.Content, "格式契约") {
			t.Fatalf("%s not overridden by release: %#v", name, skill.SkillMeta)
		}
	}
	base, err := registry.Get(ctx, "auto-mention-resolver")
	if err != nil {
		t.Fatal(err)
	}
	if base.PackID == "drama-plus" || !strings.Contains(base.Content, "重新加载") {
		t.Fatal("builtin dependency lost or stale")
	}
	if _, err := registry.ImportArchive(ctx, archive); err != nil {
		t.Fatalf("hot reimport: %v", err)
	}
}
