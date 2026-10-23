package media

import (
	"context"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
	"github.com/mediago-dev/mediago-drama/services/server/internal/testutil"
)

func TestCatalogFacetTagsDeduplicatesAndFilters(t *testing.T) {
	models := []mediaAssetModel{
		{TagsJSON: `["角色","夜景","角色"]`},
		{TagsJSON: `["角色","白天"]`},
		{TagsJSON: `invalid`},
	}

	if got := catalogFacetTags(models, "夜"); !reflect.DeepEqual(got, []string{"夜景"}) {
		t.Fatalf("filtered tags = %#v, want [夜景]", got)
	}
	if got := catalogFacetTags(models, ""); len(got) != 3 {
		t.Fatalf("all tags = %#v, want three unique tags", got)
	}
}

func TestCatalogFacetTagsReturnsEmptySlice(t *testing.T) {
	got := catalogFacetTags(nil, "")
	if got == nil || len(got) != 0 {
		t.Fatalf("empty tags = %#v, want non-nil empty slice", got)
	}
}

func TestCatalogFacetsReadsPersistedTagsByScope(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "facets.db")
	store := newTestMediaAssets(t, dbPath, t.TempDir())
	if store.initErr != nil {
		t.Fatal(store.initErr)
	}
	store.workspaceRoot = t.TempDir()

	db, err := repository.OpenGormSQLite(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer testutil.CloseDB(t, db)
	if err := repository.NewWorkspaceRepository(db).RegisterProject(context.Background(), domain.WorkspaceProjectModel{
		ID: "project-a", Name: "Project A", RelativeDir: "project-a",
	}); err != nil {
		t.Fatal(err)
	}

	asset, err := store.SaveTextWithOptions("hello", "facets.txt", "", MediaAssetSaveOptions{ProjectID: "project-a"})
	if err != nil {
		t.Fatal(err)
	}
	tags := []string{"角色", "夜景"}
	if _, ok, err := store.Update(asset.ID, "project-a", MediaAssetUpdateRequest{Tags: &tags}); err != nil || !ok {
		t.Fatalf("updating tags = ok %v, err %v", ok, err)
	}

	facets, err := store.CatalogFacets("project-a", "夜")
	if err != nil {
		t.Fatal(err)
	}
	if len(facets) != 1 || !reflect.DeepEqual(facets[0].Tags, []string{"夜景"}) {
		t.Fatalf("project-a facets = %#v, want [夜景]", facets)
	}

	other, err := store.CatalogFacets("project-b", "")
	if err != nil {
		t.Fatal(err)
	}
	if len(other) != 1 || len(other[0].Tags) != 0 {
		t.Fatalf("project-b facets = %#v, want no tags", other)
	}
}
