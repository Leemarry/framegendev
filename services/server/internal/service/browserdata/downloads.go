package browserdata

import (
	"context"
	"fmt"
	"net/url"
	"path"
	"path/filepath"
	"strings"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/timestamp"
	serviceshared "github.com/mediago-dev/mediago-drama/services/server/internal/service/shared"
)

// Browser download lifecycle values.
const (
	DownloadStatusPending     = "pending"
	DownloadStatusDownloading = "downloading"
	DownloadStatusCompleted   = "completed"
	DownloadStatusFailed      = "failed"
	DownloadStatusImported    = "imported"
	DownloadStatusCancelled   = "cancelled"
)

// Download is one browser download record. The desktop shell creates these
// records when WebContentsView reports a download; the web UI can list them
// and ask the local backend to import the completed file.
type Download struct {
	ID              string `json:"id"`
	FileName        string `json:"fileName"`
	SourceURL       string `json:"sourceUrl,omitempty"`
	MIMEType        string `json:"mimeType,omitempty"`
	SourcePath      string `json:"sourcePath,omitempty"`
	Status          string `json:"status"`
	ProjectID       string `json:"projectId,omitempty"`
	Target          string `json:"target,omitempty"`
	ImportedAssetID string `json:"importedAssetId,omitempty"`
	SizeBytes       int64  `json:"sizeBytes,omitempty"`
	CreatedAt       string `json:"createdAt"`
	UpdatedAt       string `json:"updatedAt"`
}

// DownloadInput registers a download reported by the desktop shell.
type DownloadInput struct {
	ID         string `json:"id"`
	FileName   string `json:"fileName"`
	SourceURL  string `json:"sourceUrl"`
	MIMEType   string `json:"mimeType"`
	SourcePath string `json:"sourcePath"`
	Status     string `json:"status"`
	SizeBytes  int64  `json:"sizeBytes"`
}

type downloadState struct {
	SchemaVersion int        `json:"schemaVersion"`
	Downloads     []Download `json:"downloads"`
}

// ListDownloads returns downloads newest first.
func (service *Service) ListDownloads(ctx context.Context) ([]Download, error) {
	_ = ctx
	service.mu.Lock()
	defer service.mu.Unlock()

	state, err := service.loadDownloadsLocked()
	if err != nil {
		return nil, err
	}
	result := append([]Download(nil), state.Downloads...)
	for left, right := 0, len(result)-1; left < right; left, right = left+1, right-1 {
		result[left], result[right] = result[right], result[left]
	}
	return result, nil
}

// CreateDownload records a download event from the desktop shell.
func (service *Service) CreateDownload(ctx context.Context, input DownloadInput) (Download, error) {
	_ = ctx
	service.mu.Lock()
	defer service.mu.Unlock()

	state, err := service.loadDownloadsLocked()
	if err != nil {
		return Download{}, err
	}
	download, err := normalizeDownloadInput(input)
	if err != nil {
		return Download{}, err
	}
	if download.ID == "" {
		download.ID, err = serviceshared.RandomID("download")
		if err != nil {
			return Download{}, fmt.Errorf("creating download id: %w", err)
		}
	}
	for _, existing := range state.Downloads {
		if existing.ID == download.ID {
			return Download{}, fmt.Errorf("%w: duplicate id %s", ErrInvalidDownload, download.ID)
		}
	}
	now := timestamp.FormatRFC3339Nano(time.Now())
	download.CreatedAt = now
	download.UpdatedAt = now
	state.Downloads = append(state.Downloads, download)
	if err := service.persistJSONLocked(browserDownloadsSettingKey, state); err != nil {
		return Download{}, err
	}
	return download, nil
}

// UpdateDownloadTarget stores the project and asset-library folder chosen in
// the save-to-library window.
func (service *Service) UpdateDownloadTarget(ctx context.Context, id string, projectID string, target string) (Download, error) {
	_ = ctx
	service.mu.Lock()
	defer service.mu.Unlock()

	state, err := service.loadDownloadsLocked()
	if err != nil {
		return Download{}, err
	}
	index := downloadIndex(state.Downloads, id)
	if index < 0 {
		return Download{}, ErrDownloadNotFound
	}
	projectID = strings.TrimSpace(projectID)
	if projectID == "__global__" {
		projectID = ""
	}
	state.Downloads[index].ProjectID = projectID
	state.Downloads[index].Target = strings.TrimSpace(target)
	state.Downloads[index].UpdatedAt = timestamp.FormatRFC3339Nano(time.Now())
	if err := service.persistJSONLocked(browserDownloadsSettingKey, state); err != nil {
		return Download{}, err
	}
	return state.Downloads[index], nil
}

// ImportDownload copies a completed download into the asset library and
// records the resulting asset id. The operation is idempotent.
func (service *Service) ImportDownload(ctx context.Context, id string) (Download, error) {
	service.mu.Lock()
	defer service.mu.Unlock()

	state, err := service.loadDownloadsLocked()
	if err != nil {
		return Download{}, err
	}
	index := downloadIndex(state.Downloads, id)
	if index < 0 {
		return Download{}, ErrDownloadNotFound
	}
	download := state.Downloads[index]
	if download.ImportedAssetID != "" {
		return download, nil
	}
	if strings.TrimSpace(download.SourcePath) == "" {
		return Download{}, ErrDownloadNotReady
	}
	if service.importer == nil {
		return Download{}, ErrImportUnavailable
	}
	assetID, err := service.importer.ImportFile(ctx, AssetImportRequest{
		SourcePath: download.SourcePath,
		FileName:   download.FileName,
		MIMEType:   download.MIMEType,
		ProjectID:  download.ProjectID,
		FolderID:   download.Target,
	})
	if err != nil {
		return Download{}, fmt.Errorf("importing browser download %s: %w", download.ID, err)
	}
	if strings.TrimSpace(assetID) == "" {
		return Download{}, fmt.Errorf("%w: importer returned an empty asset id", ErrImportUnavailable)
	}
	download.ImportedAssetID = assetID
	download.Status = DownloadStatusImported
	download.UpdatedAt = timestamp.FormatRFC3339Nano(time.Now())
	state.Downloads[index] = download
	if err := service.persistJSONLocked(browserDownloadsSettingKey, state); err != nil {
		return Download{}, err
	}
	return download, nil
}

// DeleteDownload removes one download record. Imported library assets are
// intentionally not deleted.
func (service *Service) DeleteDownload(ctx context.Context, id string) error {
	_ = ctx
	service.mu.Lock()
	defer service.mu.Unlock()

	state, err := service.loadDownloadsLocked()
	if err != nil {
		return err
	}
	index := downloadIndex(state.Downloads, id)
	if index < 0 {
		return ErrDownloadNotFound
	}
	state.Downloads = append(state.Downloads[:index], state.Downloads[index+1:]...)
	return service.persistJSONLocked(browserDownloadsSettingKey, state)
}

func (service *Service) loadDownloadsLocked() (downloadState, error) {
	state := downloadState{SchemaVersion: browserDataSchemaVersion, Downloads: []Download{}}
	found, err := service.loadJSONLocked(browserDownloadsSettingKey, &state)
	if err != nil {
		return downloadState{}, err
	}
	if !found {
		return state, nil
	}
	if state.SchemaVersion == 0 {
		state.SchemaVersion = browserDataSchemaVersion
	}
	if state.Downloads == nil {
		state.Downloads = []Download{}
	}
	return state, nil
}

func normalizeDownloadInput(input DownloadInput) (Download, error) {
	fileName := strings.TrimSpace(input.FileName)
	if fileName == "" {
		fileName = downloadNameFromPaths(input.SourcePath, input.SourceURL)
	}
	if fileName == "" {
		fileName = "download"
	}
	if len([]rune(fileName)) > 300 {
		return Download{}, fmt.Errorf("%w: file name is too long", ErrInvalidDownload)
	}
	sourceURL := strings.TrimSpace(input.SourceURL)
	if sourceURL != "" {
		if _, err := parseHTTPURL(sourceURL); err != nil {
			return Download{}, fmt.Errorf("%w: source URL is invalid", ErrInvalidDownload)
		}
	}
	status := strings.TrimSpace(input.Status)
	if status == "" {
		if strings.TrimSpace(input.SourcePath) != "" {
			status = DownloadStatusCompleted
		} else {
			status = DownloadStatusPending
		}
	}
	switch status {
	case DownloadStatusPending, DownloadStatusDownloading, DownloadStatusCompleted,
		DownloadStatusFailed, DownloadStatusImported, DownloadStatusCancelled:
	default:
		return Download{}, fmt.Errorf("%w: unknown status %s", ErrInvalidDownload, status)
	}
	if input.SizeBytes < 0 {
		return Download{}, fmt.Errorf("%w: size cannot be negative", ErrInvalidDownload)
	}
	return Download{
		ID:         strings.TrimSpace(input.ID),
		FileName:   fileName,
		SourceURL:  sourceURL,
		MIMEType:   strings.TrimSpace(input.MIMEType),
		SourcePath: strings.TrimSpace(input.SourcePath),
		Status:     status,
		SizeBytes:  input.SizeBytes,
	}, nil
}

func downloadNameFromPaths(sourcePath string, sourceURL string) string {
	if sourcePath = strings.TrimSpace(sourcePath); sourcePath != "" {
		if name := strings.TrimSpace(filepath.Base(sourcePath)); name != "" && name != "." {
			return name
		}
	}
	if sourceURL = strings.TrimSpace(sourceURL); sourceURL != "" {
		if parsed, err := url.Parse(sourceURL); err == nil {
			if name := strings.TrimSpace(path.Base(parsed.Path)); name != "" && name != "." && name != "/" {
				return name
			}
		}
	}
	return ""
}

func downloadIndex(downloads []Download, id string) int {
	id = strings.TrimSpace(id)
	for index, download := range downloads {
		if download.ID == id {
			return index
		}
	}
	return -1
}
