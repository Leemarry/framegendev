package media

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"testing"

	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
	"github.com/mediago-dev/mediago-drama/services/server/internal/testutil"
)

func TestProjectStyleReferenceRestoreAcrossProjects(t *testing.T) {
	root := t.TempDir()
	repos, err := repository.OpenWorkspaceRepositories(filepath.Join(t.TempDir(), "workspace.db"))
	if err != nil {
		t.Fatal(err)
	}
	testutil.CloseDB(t, repos.DB)
	requireMediaTestProject(t, repos.Workspace, "source")
	targetDir := requireMediaTestProject(t, repos.Workspace, "target")
	store := NewMediaAssetsFromRepository(repos.MediaAssets, filepath.Join(root, "library"), root, repos.Workspace, nil)
	img := image.NewRGBA(image.Rect(0, 0, 1, 1))
	img.Set(0, 0, color.RGBA{R: 200, A: 255})
	var data bytes.Buffer
	if err := png.Encode(&data, img); err != nil {
		t.Fatal(err)
	}
	asset, err := store.SaveBase64WithOptions(MediaKindImage, "image/png", base64.StdEncoding.EncodeToString(data.Bytes()), "", MediaAssetSaveOptions{ProjectID: "source", Source: MediaSourceUpload})
	if err != nil {
		t.Fatal(err)
	}
	reference, err := store.SnapshotProjectStyleReference("source", asset.ID)
	if err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(targetDir, filepath.FromSlash(reference.RelativePath))
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(target, data.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
	resolved, err := store.RestoreProjectStyleReference("target", reference)
	if err != nil || resolved == asset.ID || resolved == "" {
		t.Fatalf("restore with occupied ID = %q, %v", resolved, err)
	}
	again, err := store.RestoreProjectStyleReference("target", reference)
	if err != nil || again != resolved {
		t.Fatalf("repeat restore = %q, %v; want %q", again, err, resolved)
	}
	restored, found, err := store.Get(resolved)
	if err != nil || !found || restored.ProjectID != "target" || restored.FilePath != target {
		t.Fatalf("restored asset = %+v, found=%v, err=%v", restored, found, err)
	}
	if err := os.WriteFile(target, append(data.Bytes(), 1), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := store.RestoreProjectStyleReference("target", reference); err == nil {
		t.Fatal("changed reference was accepted")
	}
	original, err := os.ReadFile(asset.FilePath)
	if err != nil || !bytes.Equal(original, data.Bytes()) {
		t.Fatalf("source image changed: %v", err)
	}
}
