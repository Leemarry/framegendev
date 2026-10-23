// Package browserdata owns local browser data that does not need Electron:
// search-engine preferences, the shared bookmarks shelf, and download records.
// The real page renderer and download event source live in the desktop shell;
// this package only persists and serves their local data.
package browserdata

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"sync"

	serviceshared "github.com/mediago-dev/mediago-drama/services/server/internal/service/shared"
)

const (
	browserSettingsSettingKey  = "browser.settings.v1"
	browserBookmarksSettingKey = "browser.bookmarks.v1"
	browserDownloadsSettingKey = "browser.downloads.v1"
	browserDataSchemaVersion   = 1

	builtinEngineBaidu  = "baidu"
	builtinEngineGoogle = "google"
	maxCustomEngines    = 20
)

// Browser data errors.
var (
	ErrStoreUnavailable  = errors.New("browser data store is unavailable")
	ErrInvalidStoredData = errors.New("browser data is corrupted")
	ErrInvalidSettings   = errors.New("browser settings are invalid")
	ErrInvalidBookmark   = errors.New("browser bookmark is invalid")
	ErrBookmarkNotFound  = errors.New("browser bookmark was not found")
	ErrInvalidOrder      = errors.New("browser bookmark order is invalid")
	ErrInvalidDownload   = errors.New("browser download is invalid")
	ErrDownloadNotFound  = errors.New("browser download was not found")
	ErrDownloadNotReady  = errors.New("browser download has no local file yet")
	ErrImportUnavailable = errors.New("browser download import is unavailable")
)

// AppSettingStore persists non-secret app settings.
type AppSettingStore interface {
	GetAppSetting(key string) (string, bool, error)
	SetAppSetting(key string, value string) error
	ClearAppSetting(key string) error
}

// AssetImportRequest describes one downloaded file moving into the asset library.
type AssetImportRequest struct {
	SourcePath string
	FileName   string
	MIMEType   string
	ProjectID  string
	FolderID   string
}

// AssetImporter copies a local download into the media asset library.
type AssetImporter interface {
	ImportFile(ctx context.Context, request AssetImportRequest) (string, error)
}

// SearchEngine is one configurable search provider.
type SearchEngine struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	URLTemplate string `json:"urlTemplate"`
}

// Settings is the persisted browser preference payload.
type Settings struct {
	SchemaVersion   int            `json:"schemaVersion"`
	DefaultEngineID string         `json:"defaultEngineId"`
	CustomEngines   []SearchEngine `json:"customEngines"`
}

// Service owns browser data reads and writes.
type Service struct {
	mu       sync.Mutex
	store    AppSettingStore
	importer AssetImporter
}

// NewService returns a browser data service.
func NewService(store AppSettingStore) *Service {
	return &Service{store: store}
}

// SetAssetImporter wires the asset library importer used by download import.
func (service *Service) SetAssetImporter(importer AssetImporter) {
	if service == nil {
		return
	}
	service.mu.Lock()
	defer service.mu.Unlock()
	service.importer = importer
}

func defaultSettings() Settings {
	return Settings{
		SchemaVersion:   browserDataSchemaVersion,
		DefaultEngineID: builtinEngineBaidu,
		CustomEngines:   []SearchEngine{},
	}
}

// GetSettings returns the saved search-engine preferences.
func (service *Service) GetSettings(ctx context.Context) (Settings, error) {
	_ = ctx
	service.mu.Lock()
	defer service.mu.Unlock()

	settings := defaultSettings()
	found, err := service.loadJSONLocked(browserSettingsSettingKey, &settings)
	if err != nil {
		return Settings{}, err
	}
	if !found {
		return settings, nil
	}
	if settings.SchemaVersion == 0 {
		settings.SchemaVersion = browserDataSchemaVersion
	}
	if settings.CustomEngines == nil {
		settings.CustomEngines = []SearchEngine{}
	}
	return cloneSettings(settings), nil
}

// SaveSettings validates and persists search-engine preferences.
func (service *Service) SaveSettings(ctx context.Context, input Settings) (Settings, error) {
	_ = ctx
	service.mu.Lock()
	defer service.mu.Unlock()

	settings, err := normalizeSettings(input)
	if err != nil {
		return Settings{}, err
	}
	if err := service.persistJSONLocked(browserSettingsSettingKey, settings); err != nil {
		return Settings{}, err
	}
	return cloneSettings(settings), nil
}

func normalizeSettings(input Settings) (Settings, error) {
	if len(input.CustomEngines) > maxCustomEngines {
		return Settings{}, fmt.Errorf("%w: at most %d custom engines are allowed", ErrInvalidSettings, maxCustomEngines)
	}

	settings := Settings{
		SchemaVersion:   browserDataSchemaVersion,
		DefaultEngineID: strings.TrimSpace(input.DefaultEngineID),
		CustomEngines:   make([]SearchEngine, 0, len(input.CustomEngines)),
	}
	if settings.DefaultEngineID == "" {
		settings.DefaultEngineID = builtinEngineBaidu
	}

	seen := map[string]struct{}{}
	for _, engine := range input.CustomEngines {
		id := strings.TrimSpace(engine.ID)
		if id == "" {
			generated, err := serviceshared.RandomID("engine")
			if err != nil {
				return Settings{}, fmt.Errorf("creating search engine id: %w", err)
			}
			id = generated
		}
		if id == builtinEngineBaidu || id == builtinEngineGoogle {
			return Settings{}, fmt.Errorf("%w: %s is a built-in engine", ErrInvalidSettings, id)
		}
		if _, exists := seen[id]; exists {
			return Settings{}, fmt.Errorf("%w: duplicate engine id %s", ErrInvalidSettings, id)
		}
		seen[id] = struct{}{}

		name := strings.TrimSpace(engine.Name)
		if name == "" || len([]rune(name)) > 80 {
			return Settings{}, fmt.Errorf("%w: engine name is required and must be at most 80 characters", ErrInvalidSettings)
		}
		template := strings.TrimSpace(engine.URLTemplate)
		if err := validateSearchTemplate(template); err != nil {
			return Settings{}, fmt.Errorf("%w: %v", ErrInvalidSettings, err)
		}
		settings.CustomEngines = append(settings.CustomEngines, SearchEngine{
			ID:          id,
			Name:        name,
			URLTemplate: template,
		})
	}

	validDefault := settings.DefaultEngineID == builtinEngineBaidu || settings.DefaultEngineID == builtinEngineGoogle
	for _, engine := range settings.CustomEngines {
		if engine.ID == settings.DefaultEngineID {
			validDefault = true
			break
		}
	}
	if !validDefault {
		return Settings{}, fmt.Errorf("%w: default engine %s does not exist", ErrInvalidSettings, settings.DefaultEngineID)
	}
	return settings, nil
}

func validateSearchTemplate(template string) error {
	if template == "" {
		return errors.New("search URL template is required")
	}
	if len(template) > 2000 {
		return errors.New("search URL template is too long")
	}
	if !strings.Contains(template, "%s") {
		return errors.New("search URL template must contain %s")
	}
	parsed, err := url.Parse(strings.ReplaceAll(template, "%s", "mediago"))
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return errors.New("search URL template must be an http(s) URL")
	}
	return nil
}

func cloneSettings(settings Settings) Settings {
	settings.CustomEngines = append([]SearchEngine(nil), settings.CustomEngines...)
	if settings.CustomEngines == nil {
		settings.CustomEngines = []SearchEngine{}
	}
	return settings
}

func (service *Service) loadJSONLocked(key string, target any) (bool, error) {
	if service == nil || service.store == nil {
		return false, ErrStoreUnavailable
	}
	raw, ok, err := service.store.GetAppSetting(key)
	if err != nil {
		return false, fmt.Errorf("loading %s: %w", key, err)
	}
	if !ok || strings.TrimSpace(raw) == "" {
		return false, nil
	}
	if err := json.Unmarshal([]byte(raw), target); err != nil {
		return false, fmt.Errorf("%w: %s", ErrInvalidStoredData, key)
	}
	return true, nil
}

func (service *Service) persistJSONLocked(key string, value any) error {
	if service == nil || service.store == nil {
		return ErrStoreUnavailable
	}
	payload, err := json.Marshal(value)
	if err != nil {
		return fmt.Errorf("encoding %s: %w", key, err)
	}
	if err := service.store.SetAppSetting(key, string(payload)); err != nil {
		return fmt.Errorf("saving %s: %w", key, err)
	}
	return nil
}
