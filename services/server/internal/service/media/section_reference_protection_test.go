package media

import (
	"os"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"gorm.io/gorm"
)

func newSectionReferenceTestAsset(t *testing.T) (*MediaAssets, *gorm.DB, MediaAsset) {
	t.Helper()
	store, db := newReferenceTestStore(t)
	if err := db.Create(&domain.WorkspaceProjectModel{ID: "project", Name: "项目", RelativeDir: "project"}).Error; err != nil {
		t.Fatal(err)
	}
	asset, err := store.SaveReader(t.Context(), strings.NewReader("reference bytes"), "reference.png", "image/png", "")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Omit("Asset", "Project").Create(&domain.ProjectSectionReferenceImageModel{
		ID: "section-ref", ProjectID: "project", DocumentID: "characters", SectionID: "hero", AssetID: asset.ID,
	}).Error; err != nil {
		t.Fatal(err)
	}
	return store, db, asset
}

func TestPermanentDeletePreservesSectionReference(t *testing.T) {
	for _, catalog := range []bool{false, true} {
		name := "legacy"
		if catalog {
			name = "catalog"
		}
		t.Run(name, func(t *testing.T) {
			store, db, asset := newSectionReferenceTestAsset(t)
			remove := func() (bool, error) {
				if catalog {
					deleted, _, err := store.DeleteCatalog(asset.ID, "", AssetCatalogMutationRequest{OperationID: "delete-reference", ExpectedRevision: asset.UpdatedAt})
					return deleted, err
				}
				return store.DeleteInScope(asset.ID, "")
			}
			if deleted, err := remove(); deleted || err == nil {
				t.Fatalf("permanent delete of section reference = %v, %v; want rejection", deleted, err)
			}
			if _, err := os.Stat(asset.FilePath); err != nil {
				t.Fatalf("reference file lost: %v", err)
			}
			if _, found, err := store.Get(asset.ID); err != nil || !found {
				t.Fatalf("reference asset lost: %v, %v", found, err)
			}
			var count int64
			if err := db.Model(&domain.ProjectSectionReferenceImageModel{}).Where("id = ?", "section-ref").Count(&count).Error; err != nil || count != 1 {
				t.Fatalf("reference relationship lost: %d, %v", count, err)
			}
			if err := db.Delete(&domain.ProjectSectionReferenceImageModel{}, "id = ?", "section-ref").Error; err != nil {
				t.Fatal(err)
			}
			if deleted, err := remove(); err != nil || !deleted {
				t.Fatalf("delete after unbinding = %v, %v", deleted, err)
			}
		})
	}
}

func TestListAssetReferencesIncludesSectionReference(t *testing.T) {
	store, _, asset := newSectionReferenceTestAsset(t)
	response, found, err := store.ListAssetReferences(asset.ID)
	if err != nil || !found || len(response.References) != 1 {
		t.Fatalf("section reference usage missing: %+v, %v, %v", response, found, err)
	}
	ref := response.References[0]
	if ref.ID != "section-ref" || ref.ProjectID != "project" || ref.DocumentID != "characters" || ref.ProjectName != "项目" || ref.Removed {
		t.Fatalf("unexpected reference usage: %+v", ref)
	}
}
