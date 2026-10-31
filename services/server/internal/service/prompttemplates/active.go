package prompttemplates

import (
	"context"
	"errors"
	"strings"
	"sync"
)

// Store is the read surface the runtime uses to resolve editable system prompts.
type Store interface {
	Load(ctx context.Context) (map[string]PromptTemplate, error)
	Get(ctx context.Context, id string) (PromptTemplate, error)
}

// ErrStoreNotConfigured reports that no prompt template store was wired yet.
var ErrStoreNotConfigured = errors.New("prompt template store is not configured")

var (
	activeStoreMu sync.RWMutex
	activeStore   Store
)

// SetActiveStore sets the store used by runtime prompt rendering. Passing nil
// clears it, which restores the built-in default prompts.
func SetActiveStore(store Store) {
	activeStoreMu.Lock()
	defer activeStoreMu.Unlock()
	activeStore = store
}

// ActiveStore returns the wired store, or nil when nothing was configured.
func ActiveStore() Store {
	activeStoreMu.RLock()
	defer activeStoreMu.RUnlock()
	return activeStore
}

// ResolveContent returns the applied content of one editable prompt.
//
// It falls back to the built-in default whenever the store is unavailable or
// holds no usable content, so a prompt edit can never break a feature outright.
func ResolveContent(ctx context.Context, id string, fallback string) string {
	store := ActiveStore()
	if store == nil {
		return fallback
	}
	template, err := store.Get(ctx, id)
	if err != nil {
		return fallback
	}
	content := strings.TrimSpace(template.Content)
	if content == "" {
		return fallback
	}
	return content
}
