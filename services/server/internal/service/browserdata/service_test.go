package browserdata

import (
	"context"
	"errors"
	"strings"
	"testing"
)

type memoryStore struct {
	values map[string]string
}

func newMemoryStore() *memoryStore {
	return &memoryStore{values: map[string]string{}}
}

func (store *memoryStore) GetAppSetting(key string) (string, bool, error) {
	value, ok := store.values[key]
	return value, ok, nil
}

func (store *memoryStore) SetAppSetting(key string, value string) error {
	store.values[key] = strings.TrimSpace(value)
	return nil
}

func (store *memoryStore) ClearAppSetting(key string) error {
	delete(store.values, key)
	return nil
}

type fakeImporter struct {
	assetID string
	err     error
	calls   int
	request AssetImportRequest
}

func (importer *fakeImporter) ImportFile(_ context.Context, request AssetImportRequest) (string, error) {
	importer.calls++
	importer.request = request
	return importer.assetID, importer.err
}

func TestBrowserSettingsDefaultsAndSave(t *testing.T) {
	service := NewService(newMemoryStore())
	settings, err := service.GetSettings(context.Background())
	if err != nil {
		t.Fatalf("GetSettings: %v", err)
	}
	if settings.SchemaVersion != 1 || settings.DefaultEngineID != "baidu" {
		t.Fatalf("defaults = %#v", settings)
	}
	if len(settings.CustomEngines) != 0 {
		t.Fatalf("custom engines = %#v, want empty", settings.CustomEngines)
	}

	saved, err := service.SaveSettings(context.Background(), Settings{
		DefaultEngineID: "baidu",
		CustomEngines: []SearchEngine{
			{Name: "Custom", URLTemplate: "https://example.com/search?q=%s"},
		},
	})
	if err != nil {
		t.Fatalf("SaveSettings: %v", err)
	}
	if saved.DefaultEngineID != "baidu" || len(saved.CustomEngines) != 1 {
		t.Fatalf("saved = %#v", saved)
	}
	if saved.CustomEngines[0].ID == "" {
		t.Fatal("custom engine id was not generated")
	}
	saved, err = service.SaveSettings(context.Background(), Settings{
		DefaultEngineID: saved.CustomEngines[0].ID,
		CustomEngines:   saved.CustomEngines,
	})
	if err != nil {
		t.Fatalf("SaveSettings with custom default: %v", err)
	}
	if saved.DefaultEngineID != saved.CustomEngines[0].ID {
		t.Fatalf("saved default = %q", saved.DefaultEngineID)
	}

	invalid := []Settings{
		{DefaultEngineID: "missing"},
		{DefaultEngineID: "baidu", CustomEngines: []SearchEngine{{Name: "No template", URLTemplate: "https://example.com"}}},
		{DefaultEngineID: "baidu", CustomEngines: []SearchEngine{{Name: "Bad", URLTemplate: "ftp://example.com/%s"}}},
	}
	for _, input := range invalid {
		if _, err := service.SaveSettings(context.Background(), input); !errors.Is(err, ErrInvalidSettings) {
			t.Fatalf("SaveSettings(%#v) error = %v, want ErrInvalidSettings", input, err)
		}
	}
}

func TestBookmarksCRUDAndOrder(t *testing.T) {
	service := NewService(newMemoryStore())
	first, err := service.CreateBookmark(context.Background(), BookmarkInput{
		Title: "Example",
		URL:   "https://example.com/a",
	})
	if err != nil {
		t.Fatalf("CreateBookmark first: %v", err)
	}
	second, err := service.CreateBookmark(context.Background(), BookmarkInput{
		URL: "https://example.com/b",
	})
	if err != nil {
		t.Fatalf("CreateBookmark second: %v", err)
	}
	if second.Title != "example.com" {
		t.Fatalf("fallback title = %q", second.Title)
	}

	bookmarks, err := service.ListBookmarks(context.Background())
	if err != nil || len(bookmarks) != 2 || bookmarks[0].ID != first.ID {
		t.Fatalf("ListBookmarks = %#v, %v", bookmarks, err)
	}

	updated, err := service.UpdateBookmark(context.Background(), first.ID, "Renamed")
	if err != nil || updated.Title != "Renamed" {
		t.Fatalf("UpdateBookmark = %#v, %v", updated, err)
	}

	reordered, err := service.ReorderBookmarks(context.Background(), []string{second.ID, first.ID})
	if err != nil || reordered[0].ID != second.ID {
		t.Fatalf("ReorderBookmarks = %#v, %v", reordered, err)
	}
	if _, err := service.ReorderBookmarks(context.Background(), []string{first.ID}); !errors.Is(err, ErrInvalidOrder) {
		t.Fatalf("short order error = %v, want ErrInvalidOrder", err)
	}

	if err := service.DeleteBookmark(context.Background(), first.ID); err != nil {
		t.Fatalf("DeleteBookmark: %v", err)
	}
	bookmarks, err = service.ListBookmarks(context.Background())
	if err != nil || len(bookmarks) != 1 || bookmarks[0].ID != second.ID {
		t.Fatalf("ListBookmarks after delete = %#v, %v", bookmarks, err)
	}
}

func TestBookmarksCorruptStateFailsLoudly(t *testing.T) {
	store := newMemoryStore()
	store.values[browserBookmarksSettingKey] = `{broken`
	service := NewService(store)
	if _, err := service.ListBookmarks(context.Background()); !errors.Is(err, ErrInvalidStoredData) {
		t.Fatalf("ListBookmarks error = %v, want ErrInvalidStoredData", err)
	}
	if store.values[browserBookmarksSettingKey] != `{broken` {
		t.Fatal("corrupt data was overwritten")
	}
}

func TestDownloadsTargetAndImport(t *testing.T) {
	store := newMemoryStore()
	service := NewService(store)
	importer := &fakeImporter{assetID: "asset-1"}
	service.SetAssetImporter(importer)

	download, err := service.CreateDownload(context.Background(), DownloadInput{
		FileName:   "clip.mp4",
		SourceURL:  "https://example.com/clip.mp4",
		SourcePath: `C:\Downloads\clip.mp4`,
		MIMEType:   "video/mp4",
		SizeBytes:  42,
	})
	if err != nil {
		t.Fatalf("CreateDownload: %v", err)
	}
	if download.Status != DownloadStatusCompleted {
		t.Fatalf("status = %q, want completed", download.Status)
	}

	if _, err := service.UpdateDownloadTarget(context.Background(), download.ID, "project-1", "folder-1"); err != nil {
		t.Fatalf("UpdateDownloadTarget: %v", err)
	}
	imported, err := service.ImportDownload(context.Background(), download.ID)
	if err != nil {
		t.Fatalf("ImportDownload: %v", err)
	}
	if imported.ImportedAssetID != "asset-1" || imported.Status != DownloadStatusImported {
		t.Fatalf("imported = %#v", imported)
	}
	if importer.request.ProjectID != "project-1" || importer.request.FolderID != "folder-1" {
		t.Fatalf("import request = %#v", importer.request)
	}
	if _, err := service.ImportDownload(context.Background(), download.ID); err != nil {
		t.Fatalf("second ImportDownload: %v", err)
	}
	if importer.calls != 1 {
		t.Fatalf("importer calls = %d, want 1", importer.calls)
	}

	if err := service.DeleteDownload(context.Background(), download.ID); err != nil {
		t.Fatalf("DeleteDownload: %v", err)
	}
	if _, err := service.ImportDownload(context.Background(), download.ID); !errors.Is(err, ErrDownloadNotFound) {
		t.Fatalf("ImportDownload deleted error = %v, want ErrDownloadNotFound", err)
	}
}

func TestDownloadWithoutLocalFileIsNotReady(t *testing.T) {
	service := NewService(newMemoryStore())
	download, err := service.CreateDownload(context.Background(), DownloadInput{
		FileName: "pending.bin",
	})
	if err != nil {
		t.Fatalf("CreateDownload: %v", err)
	}
	if _, err := service.ImportDownload(context.Background(), download.ID); !errors.Is(err, ErrDownloadNotReady) {
		t.Fatalf("ImportDownload error = %v, want ErrDownloadNotReady", err)
	}
}

func TestNilStoreIsUnavailable(t *testing.T) {
	service := NewService(nil)
	if _, err := service.GetSettings(context.Background()); !errors.Is(err, ErrStoreUnavailable) {
		t.Fatalf("GetSettings error = %v, want ErrStoreUnavailable", err)
	}
}
