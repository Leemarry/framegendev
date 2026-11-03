package document

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
)

func TestListProjectsDoesNotCreateMissingWorkDirectory(t *testing.T) {
	store := requireDocumentStore(t)
	projectDir := requireTestProject(t, store, "project-readonly")

	workDir := filepath.Join(projectDir, "work")
	if err := os.RemoveAll(workDir); err != nil {
		t.Fatal(err)
	}

	projects, err := store.ListProjects()
	if err != nil {
		t.Fatalf("listing projects: %v", err)
	}
	if _, err := os.Stat(workDir); !os.IsNotExist(err) {
		t.Fatalf("listing must not recreate the work directory, stat err = %v", err)
	}
	if len(projects.Projects) != 1 || projects.Projects[0].DocumentCount != 0 {
		t.Fatalf("projects = %+v", projects.Projects)
	}
}

func TestListProjectsCountsDocumentsAndSkipsOverview(t *testing.T) {
	store := requireDocumentStore(t)
	projectDir := requireTestProject(t, store, "project-count")

	writeDocument(t, filepath.Join(projectDir, "work", "scene.md"), "scene", "scene")
	writeDocument(t, filepath.Join(projectDir, "work", "cast.md"), "cast", "cast")
	writeDocument(t, filepath.Join(projectDir, "work", "overview.md"), OverviewDocumentID, "overview")
	if err := os.WriteFile(filepath.Join(projectDir, "work", "notes.tmp"), []byte("ignored"), 0o644); err != nil {
		t.Fatal(err)
	}

	projects, err := store.ListProjects()
	if err != nil {
		t.Fatalf("listing projects: %v", err)
	}
	if got := projects.Projects[0].DocumentCount; got != 2 {
		t.Fatalf("document count = %d, want 2 (overview excluded, tmp ignored)", got)
	}
}

func TestListProjectsResolvesStaleAbsoluteProjectDir(t *testing.T) {
	workspaceDir := t.TempDir()
	store := newWorkspaceStateService(t, workspaceDir)
	if store.initErr != nil {
		t.Fatalf("initializing store: %v", store.initErr)
	}

	projectDir := filepath.Join(workspaceDir, "projects", "project-moved")
	writeDocument(t, filepath.Join(projectDir, "work", "scene.md"), "scene", "scene")

	// A copied or restored workspace keeps the old absolute path in the record;
	// the workspace-relative directory is what still exists.
	staleDir := filepath.Join(t.TempDir(), "old-workspace", "projects", "project-moved")
	if err := store.workspace.UpsertProject(domain.WorkspaceProjectModel{
		ID:          "project-moved",
		Name:        "moved",
		Category:    persistedProjectCategory,
		Status:      "active",
		ProjectDir:  staleDir,
		RelativeDir: "projects/project-moved",
	}); err != nil {
		t.Fatalf("seeding project: %v", err)
	}

	projects, err := store.ListProjects()
	if err != nil {
		t.Fatalf("listing projects: %v", err)
	}
	if len(projects.Projects) != 1 {
		t.Fatalf("projects = %+v", projects.Projects)
	}
	if got := projects.Projects[0].ProjectDir; got != projectDir {
		t.Fatalf("project dir = %q, want %q", got, projectDir)
	}
	if got := projects.Projects[0].DocumentCount; got != 1 {
		t.Fatalf("document count = %d, want 1", got)
	}
}

func writeDocument(t *testing.T, path string, id string, title string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	content := "---\nid: " + id + "\ntitle: " + title + "\n---\n\n# " + title + "\n"
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestWorkspaceStateMetadataOmitsBodiesWithoutBreakingFullRead(t *testing.T) {
	store := requireDocumentStore(t)
	projectDir := requireTestProject(t, store, "project-metadata")
	body := strings.Repeat("镜头描述。", 2000)
	path := filepath.Join(projectDir, "work", "scene.md")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("---\nid: scene\ntitle: 场景\n---\n\n"+body), 0o644); err != nil {
		t.Fatal(err)
	}

	metadataState, err := store.LoadWorkspaceStateMetadata("project-metadata")
	if err != nil {
		t.Fatal(err)
	}
	if len(metadataState.Documents) != 1 {
		t.Fatalf("documents = %d", len(metadataState.Documents))
	}
	if got := metadataState.Documents[0]; got.Content != "" || got.Title != "场景" {
		t.Fatalf("metadata projection = %+v", got)
	}

	// 元数据扫描不能污染正文缓存：紧接着的整读仍要拿到完整正文。
	fullState, err := store.LoadWorkspaceState("project-metadata")
	if err != nil {
		t.Fatal(err)
	}
	if got := fullState.Documents[0].Content; strings.TrimSpace(got) != body {
		t.Fatalf("full read returned %d bytes, want %d", len(got), len(body))
	}

	metadataList, err := store.ListWorkspaceDocumentMetadata("project-metadata")
	if err != nil {
		t.Fatal(err)
	}
	if len(metadataList.Documents) != 1 || metadataList.Documents[0].Content != "" {
		t.Fatalf("document metadata list = %+v", metadataList.Documents)
	}
}
