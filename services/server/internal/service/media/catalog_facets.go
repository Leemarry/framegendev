package media

import (
	"sort"
	"strings"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
)

// AssetCatalogFacet is one page of catalog facet data. The official asset
// library reads tags by flat-mapping every page's Tags and follows NextCursor
// only while it is present.
type AssetCatalogFacet struct {
	Tags       []string `json:"tags"`
	NextCursor string   `json:"nextCursor,omitempty"`
}

// CatalogFacets returns the tags visible in one catalog scope. It reads only
// tags_json so opening the tag suggestions does not trigger metadata backfill.
func (store *MediaAssets) CatalogFacets(projectID, query string) ([]AssetCatalogFacet, error) {
	if store == nil {
		return nil, nil
	}
	if store.initErr != nil {
		return nil, store.initErr
	}

	store.mu.RLock()
	models, err := store.repo.ListMediaAssets(domain.CleanProjectID(projectID))
	store.mu.RUnlock()
	if err != nil {
		return nil, err
	}

	return []AssetCatalogFacet{{Tags: catalogFacetTags(models, query)}}, nil
}

func catalogFacetTags(models []mediaAssetModel, query string) []string {
	seen := make(map[string]struct{})
	tags := make([]string, 0)
	needle := strings.ToLower(strings.TrimSpace(query))
	for _, model := range models {
		for _, raw := range libraryTagsFromJSON(model.TagsJSON) {
			tag := strings.TrimSpace(raw)
			if tag == "" {
				continue
			}
			key := strings.ToLower(tag)
			if needle != "" && !strings.Contains(key, needle) {
				continue
			}
			if _, exists := seen[key]; exists {
				continue
			}
			seen[key] = struct{}{}
			tags = append(tags, tag)
		}
	}
	sort.Strings(tags)
	return tags
}
