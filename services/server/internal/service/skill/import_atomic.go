package skill

import (
	"context"
	"fmt"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/promptpack"
	"strings"
)

// AtomicPackStore is the transactional ZIP import capability of the pack store.
type AtomicPackStore interface {
	ImportSkillEntries(context.Context, promptpack.Pack, []promptpack.Entry) ([]promptpack.ImportedSkillEntry, error)
}

// ImportArchive parses all skills before writing any of them. Invalid imports leave the installed pack unchanged.
func (registry *Registry) ImportArchive(ctx context.Context, data []byte) (ImportResult, error) {
	var manifest PackManifest
	files, _, skipped, err := parseSkillPackZip(data, &manifest)
	if err != nil {
		return ImportResult{}, err
	}
	if manifest.Name == "" {
		return ImportResult{}, fmt.Errorf("%w: manifest.json with a stable name is required", ErrInvalidPack)
	}
	result, err := registry.importFiles(ctx, promptpack.Pack{ID: manifest.Name, Name: manifest.Name, Version: manifest.Version, Runtime: manifest.Runtime}, files)
	result.Skipped = skipped
	return result, err
}

// ImportPack imports parsed files atomically; packID may include a version suffix for legacy callers.
func (registry *Registry) ImportPack(ctx context.Context, packID string, files []ImportFile) (ImportResult, error) {
	id, version, _ := strings.Cut(packID, "@")
	return registry.importFiles(ctx, promptpack.Pack{ID: id, Name: id, Version: version}, files)
}
func (registry *Registry) importFiles(ctx context.Context, pack promptpack.Pack, files []ImportFile) (ImportResult, error) {
	store, ok := registry.store.(AtomicPackStore)
	if !ok {
		return ImportResult{}, fmt.Errorf("atomic skill pack store is not configured")
	}
	entries := make([]promptpack.Entry, 0, len(files))
	result := ImportResult{PackID: pack.ID, Installed: []ImportedSkill{}}
	for _, file := range files {
		parsed, err := ParseRaw(file.Name, file.Content)
		if err != nil {
			return ImportResult{}, fmt.Errorf("%s: %w", file.Name, err)
		}
		entries = append(entries, entryFromSkill(parsed))
	}
	written, err := store.ImportSkillEntries(ctx, pack, entries)
	if err != nil {
		return ImportResult{}, err
	}
	for _, item := range written {
		entry := item.Entry
		imported := ImportedSkill{Name: entry.Slug, Title: entry.Title, Description: entry.Description, Updated: item.Updated}
		if item.Updated {
			result.Updated = append(result.Updated, imported)
		} else {
			result.Installed = append(result.Installed, imported)
		}
	}
	return result, nil
}
