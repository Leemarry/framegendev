package media

import (
	"reflect"
	"testing"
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
