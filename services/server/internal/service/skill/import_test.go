package skill

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"github.com/glebarez/sqlite"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/promptpack"
	"gorm.io/gorm"
	"path/filepath"
	"strings"
	"testing"
)

// buildPackZip assembles an in-memory skill pack archive from path→content pairs.
func buildPackZip(t *testing.T, files map[string]string) []byte {
	t.Helper()
	var buffer bytes.Buffer
	writer := zip.NewWriter(&buffer)
	// Deterministic order keeps assertions stable.
	paths := make([]string, 0, len(files))
	for path := range files {
		paths = append(paths, path)
	}
	for i := 0; i < len(paths); i++ {
		for j := i + 1; j < len(paths); j++ {
			if paths[j] < paths[i] {
				paths[i], paths[j] = paths[j], paths[i]
			}
		}
	}
	for _, path := range paths {
		entry, err := writer.Create(path)
		if err != nil {
			t.Fatalf("creating zip entry %s: %v", path, err)
		}
		if _, err := entry.Write([]byte(files[path])); err != nil {
			t.Fatalf("writing zip entry %s: %v", path, err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatalf("closing zip: %v", err)
	}
	return buffer.Bytes()
}

func testSkillMarkdown(name string, title string) string {
	return "---\nname: " + name + "\ntitle: " + title + "\ndescription: " + title + "的技能\n---\n\n# " + title + "\n\n正文。\n"
}

func TestParseSkillPackZipReadsSkillsAndManifest(t *testing.T) {
	archive := buildPackZip(t, map[string]string{
		"drama-pro/manifest.json":           `{"name":"drama-pro","version":"1.0.0"}`,
		"drama-pro/skills/drama-a/SKILL.md": testSkillMarkdown("drama-a", "技能甲"),
		"drama-pro/skills/drama-b/SKILL.md": testSkillMarkdown("drama-b", "技能乙"),
		"drama-pro/README.md":               "说明文件",
	})

	files, packID, skipped, err := ParseSkillPackZip(archive)
	if err != nil {
		t.Fatalf("ParseSkillPackZip() error = %v, want nil", err)
	}
	if packID != "drama-pro@1.0.0" {
		t.Fatalf("packID = %q, want %q", packID, "drama-pro@1.0.0")
	}
	if len(files) != 2 {
		t.Fatalf("files = %d, want 2", len(files))
	}
	if files[0].Name != "drama-a" || files[1].Name != "drama-b" {
		t.Fatalf("names = [%s %s], want [drama-a drama-b]", files[0].Name, files[1].Name)
	}
	if len(skipped) != 1 || skipped[0].Path != "drama-pro/README.md" {
		t.Fatalf("skipped = %#v, want only README.md", skipped)
	}
}

func TestParseSkillPackZipRejectsPathTraversal(t *testing.T) {
	archive := buildPackZip(t, map[string]string{
		"../evil/SKILL.md": testSkillMarkdown("evil", "越权"),
	})

	_, _, _, err := ParseSkillPackZip(archive)
	if err == nil {
		t.Fatal("ParseSkillPackZip() error = nil, want rejection")
	}
	if !errors.Is(err, ErrInvalidPack) {
		t.Fatalf("error = %v, want ErrInvalidPack", err)
	}
}

func TestParseSkillPackZipRequiresSkillFile(t *testing.T) {
	archive := buildPackZip(t, map[string]string{
		"drama-pro/README.md": "只有说明",
	})

	_, _, _, err := ParseSkillPackZip(archive)
	if !errors.Is(err, ErrInvalidPack) {
		t.Fatalf("error = %v, want ErrInvalidPack", err)
	}
}

func TestParseSkillPackZipRejectsOversizedFile(t *testing.T) {
	huge := strings.Repeat("a", ImportMaxFileBytes+1)
	archive := buildPackZip(t, map[string]string{
		"drama-pro/skills/drama-a/SKILL.md": huge,
	})

	_, _, _, err := ParseSkillPackZip(archive)
	if !errors.Is(err, ErrInvalidPack) {
		t.Fatalf("error = %v, want ErrInvalidPack", err)
	}
}

func TestParseSkillPackZipAppendsReferences(t *testing.T) {
	archive := buildPackZip(t, map[string]string{
		"drama-pro/skills/drama-a/SKILL.md":            testSkillMarkdown("drama-a", "技能甲"),
		"drama-pro/skills/drama-a/references/notes.md": "参考细节：节拍认领必须连续。",
	})

	files, _, _, err := ParseSkillPackZip(archive)
	if err != nil {
		t.Fatalf("ParseSkillPackZip() error = %v, want nil", err)
	}
	if len(files) != 1 {
		t.Fatalf("files = %d, want 1", len(files))
	}
	if !strings.Contains(files[0].Content, "节拍认领必须连续") {
		t.Fatalf("references were not appended: %q", files[0].Content)
	}
}

func TestImportPackInstallsThenUpdates(t *testing.T) {
	registry := newImportTestRegistry(t)
	files := []ImportFile{{Name: "drama-a", Content: testSkillMarkdown("drama-a", "技能甲")}}

	first, err := registry.ImportPack(context.Background(), "drama-pro@1.0.0", files)
	if err != nil {
		t.Fatalf("ImportPack() error = %v, want nil", err)
	}
	if len(first.Installed) != 1 || len(first.Updated) != 0 {
		t.Fatalf("first run installed=%d updated=%d, want 1/0", len(first.Installed), len(first.Updated))
	}
	if first.Installed[0].Name != "drama-a" {
		t.Fatalf("installed name = %q, want drama-a", first.Installed[0].Name)
	}

	second, err := registry.ImportPack(context.Background(), "drama-pro@1.0.1", files)
	if err != nil {
		t.Fatalf("ImportPack() second run error = %v, want nil", err)
	}
	if len(second.Updated) != 1 || len(second.Installed) != 0 {
		t.Fatalf("second run installed=%d updated=%d, want 0/1", len(second.Installed), len(second.Updated))
	}
}

func TestImportPackRejectsInvalidSkillAtomically(t *testing.T) {
	registry := newImportTestRegistry(t)
	_, err := registry.ImportPack(context.Background(), "test-plus@1", []ImportFile{{Name: "broken", Content: "no frontmatter"}, {Name: "drama-a", Content: testSkillMarkdown("drama-a", "Valid")}})
	if err == nil {
		t.Fatal("expected rejection")
	}
	if _, err := registry.Get(context.Background(), "drama-a"); !errors.Is(err, ErrSkillNotFound) {
		t.Fatalf("partial write: %v", err)
	}
}
func newImportTestRegistry(t *testing.T) *Registry {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "packs.db")), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })
	if err := db.AutoMigrate(&domain.PackModel{}, &domain.PackEntryModel{}, &domain.PackCategoryModel{}, &domain.PromptCategoryModel{}, &domain.PromptLibraryEntryModel{}); err != nil {
		t.Fatal(err)
	}
	return NewRegistryWithStore(promptpack.NewServiceFromRepositoryWithPackFilesDir(repository.NewPackRepositoryFromDB(db), repository.NewPromptLibraryRepositoryFromDB(db), nil, filepath.Join(t.TempDir(), "packs")))
}
