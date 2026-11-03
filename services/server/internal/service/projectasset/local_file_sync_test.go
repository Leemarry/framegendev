package projectasset

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
	"github.com/mediago-dev/mediago-drama/services/server/internal/testutil"
)

// 列表接口不再扫盘：第一次读导入工作目录，之后靠 SyncFromDisk（文件监听）更新。
func TestProjectAssetsListImportsOnceAndSyncsOnDemand(t *testing.T) {
	repos, err := repository.OpenWorkspaceRepositories(filepath.Join(t.TempDir(), "workspace.db"))
	testutil.CloseDB(t, repos.DB)
	if err != nil {
		t.Fatalf("OpenWorkspaceRepositories() error = %v", err)
	}
	projectID := "project-work-sync"
	projectDir := requireProjectAssetTestProject(t, repos.Workspace, projectID)
	workDir := filepath.Join(projectDir, "work")
	if err := os.MkdirAll(workDir, 0o755); err != nil {
		t.Fatalf("creating work dir: %v", err)
	}
	requireAssetFile(t, filepath.Join(workDir, "notes.txt"), "hello")

	store := NewProjectAssetsFromRepository(
		repos.ProjectAssets,
		filepath.Join(t.TempDir(), "assets"),
		filepath.Join(t.TempDir(), "workspace"),
		repos.Workspace,
		nil,
	)

	imported, err := store.List(projectID)
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if len(imported) != 1 {
		t.Fatalf("first list should import the work directory, got %d assets", len(imported))
	}

	// 新文件不会自己出现：读接口只查库，这是本次优化的核心。
	requireAssetFile(t, filepath.Join(workDir, "later.txt"), "later")
	stale, err := store.List(projectID)
	if err != nil {
		t.Fatalf("List() after adding a file error = %v", err)
	}
	if len(stale) != 1 {
		t.Fatalf("List() must not rescan the work directory, got %d assets", len(stale))
	}

	changed, err := store.SyncFromDisk(projectID)
	if err != nil {
		t.Fatalf("SyncFromDisk() error = %v", err)
	}
	if !changed {
		t.Fatal("SyncFromDisk() should report the new file as a change")
	}
	synced, err := store.List(projectID)
	if err != nil {
		t.Fatalf("List() after sync error = %v", err)
	}
	if len(synced) != 2 {
		t.Fatalf("SyncFromDisk() should import the new file, got %d assets", len(synced))
	}

	// 删除也要靠同步来收敛，行不能一直指向不存在的文件。
	if err := os.Remove(filepath.Join(workDir, "notes.txt")); err != nil {
		t.Fatalf("removing asset file: %v", err)
	}
	changed, err = store.SyncFromDisk(projectID)
	if err != nil {
		t.Fatalf("SyncFromDisk() after removal error = %v", err)
	}
	if !changed {
		t.Fatal("SyncFromDisk() should report the removed file as a change")
	}
	// 没有新变化时不能再报变更，否则事件会一直推。
	changed, err = store.SyncFromDisk(projectID)
	if err != nil {
		t.Fatalf("SyncFromDisk() on a settled directory error = %v", err)
	}
	if changed {
		t.Fatal("SyncFromDisk() should report no change when nothing moved")
	}
	afterRemoval, err := store.List(projectID)
	if err != nil {
		t.Fatalf("List() after removal error = %v", err)
	}
	if len(afterRemoval) != 1 {
		t.Fatalf("SyncFromDisk() should prune rows for removed files, got %d assets", len(afterRemoval))
	}
}

func requireAssetFile(t *testing.T, path string, content string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatalf("writing %s: %v", path, err)
	}
}
