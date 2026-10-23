package browserdata

import (
	"context"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/timestamp"
	serviceshared "github.com/mediago-dev/mediago-drama/services/server/internal/service/shared"
)

// Bookmark is one page in the shared browser bookmarks shelf.
type Bookmark struct {
	ID         string `json:"id"`
	Title      string `json:"title"`
	URL        string `json:"url"`
	FaviconURL string `json:"faviconUrl,omitempty"`
	CreatedAt  string `json:"createdAt"`
	UpdatedAt  string `json:"updatedAt"`
}

// BookmarkInput is the create payload accepted by the bookmarks API.
type BookmarkInput struct {
	Title      string `json:"title"`
	URL        string `json:"url"`
	FaviconURL string `json:"faviconUrl"`
}

type bookmarkState struct {
	SchemaVersion int        `json:"schemaVersion"`
	Bookmarks     []Bookmark `json:"bookmarks"`
}

// ListBookmarks returns the shared bookmarks shelf in display order.
func (service *Service) ListBookmarks(ctx context.Context) ([]Bookmark, error) {
	_ = ctx
	service.mu.Lock()
	defer service.mu.Unlock()

	state, err := service.loadBookmarksLocked()
	if err != nil {
		return nil, err
	}
	return append([]Bookmark(nil), state.Bookmarks...), nil
}

// CreateBookmark adds a page to the end of the shared shelf.
func (service *Service) CreateBookmark(ctx context.Context, input BookmarkInput) (Bookmark, error) {
	_ = ctx
	service.mu.Lock()
	defer service.mu.Unlock()

	state, err := service.loadBookmarksLocked()
	if err != nil {
		return Bookmark{}, err
	}

	parsed, err := parseHTTPURL(input.URL)
	if err != nil {
		return Bookmark{}, fmt.Errorf("%w: %v", ErrInvalidBookmark, err)
	}
	title, err := normalizeBookmarkTitle(input.Title, parsed, true)
	if err != nil {
		return Bookmark{}, err
	}
	faviconURL, err := normalizeOptionalHTTPURL(input.FaviconURL)
	if err != nil {
		return Bookmark{}, fmt.Errorf("%w: favicon %v", ErrInvalidBookmark, err)
	}
	id, err := serviceshared.RandomID("bookmark")
	if err != nil {
		return Bookmark{}, fmt.Errorf("creating bookmark id: %w", err)
	}
	now := timestamp.FormatRFC3339Nano(time.Now())
	bookmark := Bookmark{
		ID:         id,
		Title:      title,
		URL:        parsed.String(),
		FaviconURL: faviconURL,
		CreatedAt:  now,
		UpdatedAt:  now,
	}
	state.Bookmarks = append(state.Bookmarks, bookmark)
	if err := service.persistJSONLocked(browserBookmarksSettingKey, state); err != nil {
		return Bookmark{}, err
	}
	return bookmark, nil
}

// UpdateBookmark renames one bookmark. The official PATCH only accepts a title.
func (service *Service) UpdateBookmark(ctx context.Context, id string, title string) (Bookmark, error) {
	_ = ctx
	service.mu.Lock()
	defer service.mu.Unlock()

	state, err := service.loadBookmarksLocked()
	if err != nil {
		return Bookmark{}, err
	}
	index := bookmarkIndex(state.Bookmarks, id)
	if index < 0 {
		return Bookmark{}, ErrBookmarkNotFound
	}
	parsed, err := url.Parse(state.Bookmarks[index].URL)
	if err != nil {
		return Bookmark{}, fmt.Errorf("%w: stored bookmark URL is invalid", ErrInvalidStoredData)
	}
	normalized, err := normalizeBookmarkTitle(title, parsed, false)
	if err != nil {
		return Bookmark{}, err
	}
	state.Bookmarks[index].Title = normalized
	state.Bookmarks[index].UpdatedAt = timestamp.FormatRFC3339Nano(time.Now())
	if err := service.persistJSONLocked(browserBookmarksSettingKey, state); err != nil {
		return Bookmark{}, err
	}
	return state.Bookmarks[index], nil
}

// DeleteBookmark removes one bookmark from the shelf.
func (service *Service) DeleteBookmark(ctx context.Context, id string) error {
	_ = ctx
	service.mu.Lock()
	defer service.mu.Unlock()

	state, err := service.loadBookmarksLocked()
	if err != nil {
		return err
	}
	index := bookmarkIndex(state.Bookmarks, id)
	if index < 0 {
		return ErrBookmarkNotFound
	}
	state.Bookmarks = append(state.Bookmarks[:index], state.Bookmarks[index+1:]...)
	return service.persistJSONLocked(browserBookmarksSettingKey, state)
}

// ReorderBookmarks applies a complete reorder request from the drag shelf.
func (service *Service) ReorderBookmarks(ctx context.Context, ids []string) ([]Bookmark, error) {
	_ = ctx
	service.mu.Lock()
	defer service.mu.Unlock()

	state, err := service.loadBookmarksLocked()
	if err != nil {
		return nil, err
	}
	if len(ids) != len(state.Bookmarks) {
		return nil, fmt.Errorf("%w: expected %d ids, got %d", ErrInvalidOrder, len(state.Bookmarks), len(ids))
	}
	byID := make(map[string]Bookmark, len(state.Bookmarks))
	for _, bookmark := range state.Bookmarks {
		byID[bookmark.ID] = bookmark
	}
	ordered := make([]Bookmark, 0, len(ids))
	seen := make(map[string]struct{}, len(ids))
	for _, rawID := range ids {
		id := strings.TrimSpace(rawID)
		if _, exists := seen[id]; exists {
			return nil, fmt.Errorf("%w: duplicate id %s", ErrInvalidOrder, id)
		}
		bookmark, exists := byID[id]
		if !exists {
			return nil, fmt.Errorf("%w: unknown id %s", ErrInvalidOrder, id)
		}
		seen[id] = struct{}{}
		ordered = append(ordered, bookmark)
	}
	state.Bookmarks = ordered
	if err := service.persistJSONLocked(browserBookmarksSettingKey, state); err != nil {
		return nil, err
	}
	return append([]Bookmark(nil), ordered...), nil
}

func (service *Service) loadBookmarksLocked() (bookmarkState, error) {
	state := bookmarkState{SchemaVersion: browserDataSchemaVersion, Bookmarks: []Bookmark{}}
	found, err := service.loadJSONLocked(browserBookmarksSettingKey, &state)
	if err != nil {
		return bookmarkState{}, err
	}
	if !found {
		return state, nil
	}
	if state.SchemaVersion == 0 {
		state.SchemaVersion = browserDataSchemaVersion
	}
	if state.Bookmarks == nil {
		state.Bookmarks = []Bookmark{}
	}
	return state, nil
}

func bookmarkIndex(bookmarks []Bookmark, id string) int {
	id = strings.TrimSpace(id)
	for index, bookmark := range bookmarks {
		if bookmark.ID == id {
			return index
		}
	}
	return -1
}

func parseHTTPURL(value string) (*url.URL, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil, fmt.Errorf("URL is required")
	}
	if len(value) > 4096 {
		return nil, fmt.Errorf("URL is too long")
	}
	parsed, err := url.Parse(value)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return nil, fmt.Errorf("URL must be an absolute http(s) URL")
	}
	return parsed, nil
}

func normalizeOptionalHTTPURL(value string) (string, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "", nil
	}
	parsed, err := parseHTTPURL(value)
	if err != nil {
		return "", err
	}
	return parsed.String(), nil
}

func normalizeBookmarkTitle(value string, parsed *url.URL, allowFallback bool) (string, error) {
	title := strings.TrimSpace(value)
	if title == "" && allowFallback {
		title = strings.TrimPrefix(parsed.Hostname(), "www.")
	}
	if title == "" {
		return "", fmt.Errorf("%w: title is required", ErrInvalidBookmark)
	}
	if len([]rune(title)) > 300 {
		return "", fmt.Errorf("%w: title must be at most 300 characters", ErrInvalidBookmark)
	}
	return title, nil
}
