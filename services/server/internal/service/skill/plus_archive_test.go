package skill

import (
	"context"
	"os"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/services/server/internal/service/promptpack"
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
	pipeline, err := registry.Get(ctx, "document-automation")
	if err != nil {
		t.Fatal(err)
	}
	for _, phrase := range []string{"默认原生横屏 16:9、无黑边", "文本交付范围", "剧本、角色设定文本、分镜文本分别列为交付物"} {
		if !strings.Contains(pipeline.Content, phrase) {
			t.Fatalf("loaded Plus pipeline missing %q", phrase)
		}
	}
	base, err := registry.Get(ctx, "auto-mention-resolver")
	if err != nil {
		t.Fatal(err)
	}
	if base.PackID == "drama-plus" || !strings.Contains(base.Content, "重新加载") {
		t.Fatal("builtin dependency lost or stale")
	}
	sop, err := registry.Get(ctx, "sop")
	if err != nil || sop.PackID != "builtin" || !strings.Contains(sop.Content, "checklist.md") {
		t.Fatalf("builtin sop unavailable after Plus import: %#v, %v", sop, err)
	}
	for _, pair := range []struct{ alias, target string }{
		{"character-writer", "drama-character-writer"},
		{"scene-writer", "drama-scene-writer"},
		{"prop-writer", "drama-prop-writer"},
		{"character-image", "drama-character-prompt"},
		{"scene-image", "drama-scene-prompt"},
		{"prop-image", "drama-prop-prompt"},
	} {
		alias, err := registry.Get(ctx, pair.alias)
		if err != nil {
			t.Fatal(err)
		}
		target, err := registry.Get(ctx, pair.target)
		if err != nil {
			t.Fatal(err)
		}
		if alias.PackID != "drama-plus" || alias.Content != target.Content {
			t.Fatalf("%s does not resolve to %s", pair.alias, pair.target)
		}
	}
	scene, err := registry.Get(ctx, "scene-image")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"两个可生成 H2", "多角度探索板", "柜台长边朝向", "修表店"} {
		if !strings.Contains(scene.Content, want) {
			t.Fatalf("scene skill or its reference missing %q", want)
		}
	}
	store := registry.store.(*promptpack.Service)
	if _, err := store.SetEnabled(ctx, "drama-plus", false); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"character-writer", "scene-writer", "prop-writer", "character-image"} {
		item, err := registry.Get(ctx, name)
		if err != nil || item.PackID != "builtin" {
			t.Fatalf("%s did not restore builtin: %#v, %v", name, item.SkillMeta, err)
		}
	}
	if _, err := store.SetEnabled(ctx, "drama-plus", true); err != nil {
		t.Fatal(err)
	}
	if _, err := registry.ImportArchive(ctx, archive); err != nil {
		t.Fatalf("hot reimport: %v", err)
	}
}
