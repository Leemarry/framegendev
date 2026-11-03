package document

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// A workspace sync commits in the background, but the history panel must still
// show the version that was just written.
func TestSyncedDocumentAppearsInHistoryOnRead(t *testing.T) {
	store := requireDocumentStore(t)
	projectID := "async-history-project"
	projectDir := requireTestProject(t, store, projectID)

	writeWorkFile(t, projectDir, "alpha.md", "---\nid: scene-alpha\ntitle: Alpha\n---\n\n正文\n")
	if _, err := store.SyncLocalMarkdownFiles(projectID); err != nil {
		t.Fatalf("sync: %v", err)
	}

	documentID := docIDByFilename(t, store, projectID, "alpha.md")
	history, err := store.ListDocumentHistory(projectID, documentID, 20)
	if err != nil {
		t.Fatalf("listing history: %v", err)
	}
	if len(history.Items) != 1 {
		t.Fatalf("history items = %d, want 1: %#v", len(history.Items), history.Items)
	}
	if len(history.Items[0].DocumentIDs) == 0 {
		t.Fatalf("expected the commit to touch the synced document: %#v", history.Items[0])
	}
}

// Anchor injection used to commit once inside the sync and once from the
// reconcile save. One burst has to produce one snapshot.
func TestSyncCommitsAnchorInjectionOnce(t *testing.T) {
	store := requireDocumentStore(t)
	projectID := "anchor-history-project"
	projectDir := requireTestProject(t, store, projectID)

	writeWorkFile(t, projectDir, "scene.md", "## 镜头一\n\n正文\n\n## 镜头二\n\n正文")
	if _, err := store.SyncLocalMarkdownFiles(projectID); err != nil {
		t.Fatalf("sync: %v", err)
	}

	documentID := docIDByFilename(t, store, projectID, "scene.md")
	history, err := store.ListDocumentHistory(projectID, documentID, 20)
	if err != nil {
		t.Fatalf("listing history: %v", err)
	}
	if len(history.Items) != 1 {
		t.Fatalf("history items = %d, want exactly one commit: %#v", len(history.Items), history.Items)
	}

	// The injected anchors have to be part of that snapshot, otherwise they stay
	// uncommitted until the user happens to edit the document.
	version, err := store.GetDocumentHistoryVersion(projectID, documentID, history.Items[0].Hash)
	if err != nil {
		t.Fatalf("loading version: %v", err)
	}
	if !containsSectionAnchor(version.Version.Content) {
		t.Fatalf("snapshot does not carry the injected anchors: %q", version.Version.Content)
	}
}

// A sync that observes no change must not commit another snapshot.
func TestIdleSyncDoesNotCommitHistory(t *testing.T) {
	store := requireDocumentStore(t)
	projectID := "idle-history-project"
	projectDir := requireTestProject(t, store, projectID)

	writeWorkFile(t, projectDir, "alpha.md", "---\nid: scene-alpha\ntitle: Alpha\n---\n\n正文\n")
	if _, err := store.SyncLocalMarkdownFiles(projectID); err != nil {
		t.Fatalf("first sync: %v", err)
	}
	documentID := docIDByFilename(t, store, projectID, "alpha.md")
	first, err := store.ListDocumentHistory(projectID, documentID, 20)
	if err != nil {
		t.Fatalf("listing history: %v", err)
	}
	if len(first.Items) != 1 {
		t.Fatalf("history items after first sync = %d, want 1", len(first.Items))
	}

	for attempt := 0; attempt < 3; attempt++ {
		if _, err := store.SyncLocalMarkdownFiles(projectID); err != nil {
			t.Fatalf("idle sync %d: %v", attempt, err)
		}
	}
	after, err := store.ListDocumentHistory(projectID, documentID, 20)
	if err != nil {
		t.Fatalf("listing history after idle syncs: %v", err)
	}
	if len(after.Items) != len(first.Items) {
		t.Fatalf("idle syncs added commits: %d -> %d", len(first.Items), len(after.Items))
	}
}

func containsSectionAnchor(content string) bool {
	return strings.Contains(content, "<!-- section-id: ")
}

func TestWriteFileAtomicLeavesNoTemporaryFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "doc.md")
	if err := os.WriteFile(path, []byte("old"), 0o644); err != nil {
		t.Fatal(err)
	}

	if err := writeFileAtomic(path, []byte("new content"), 0o644); err != nil {
		t.Fatalf("writeFileAtomic: %v", err)
	}
	content, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(content) != "new content" {
		t.Fatalf("content = %q", content)
	}

	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name() != "doc.md" {
		t.Fatalf("unexpected files left behind: %v", entries)
	}
}

// 关停时待办要落盘：否则最后一批修改会以「工作区脏」的形式留到下次启动。
func TestCloseDocumentHistoryCommitsQueuedSnapshot(t *testing.T) {
	store := requireDocumentStore(t)
	projectID := "shutdown-history-project"
	projectDir := requireTestProject(t, store, projectID)

	writeWorkFile(t, projectDir, "alpha.md", "---\nid: shutdown-alpha\ntitle: Alpha\n---\n\n正文\n")
	if _, err := store.SyncLocalMarkdownFiles(projectID); err != nil {
		t.Fatalf("sync: %v", err)
	}
	store.CloseDocumentHistory()

	documentID := docIDByFilename(t, store, projectID, "alpha.md")
	history, err := store.ListDocumentHistory(projectID, documentID, 20)
	if err != nil {
		t.Fatalf("listing history: %v", err)
	}
	if len(history.Items) != 1 {
		t.Fatalf("closed writer should have committed the queued snapshot, got %d items", len(history.Items))
	}
}
