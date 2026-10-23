package handlers

import (
	"testing"

	"github.com/mediago-dev/mediago-drama/services/server/internal/service/media"
)

func TestToAssetCatalogAnalysisIncludesTechnicalDetailsAndPalette(t *testing.T) {
	asset := media.MediaAsset{
		ID:             "asset-1",
		Kind:           "image",
		Filename:       "cover.png",
		MIMEType:       "image/png",
		SizeBytes:      2048,
		Width:          480,
		Height:         640,
		Colors:         []string{"#112233", "#445566"},
		MetadataStatus: "ready",
		StorageStatus:  media.StorageStatusMissing,
		StorageError:   "file missing",
		UpdatedAt:      "2026-06-01T09:00:00Z",
	}

	analysis := toAssetCatalogAnalysis(asset)

	if analysis.AssetID != asset.ID || analysis.Revision != asset.UpdatedAt {
		t.Fatalf("identity = %q/%q, want %q/%q", analysis.AssetID, analysis.Revision, asset.ID, asset.UpdatedAt)
	}
	if analysis.Status != media.StorageStatusMissing {
		t.Fatalf("status = %q, want %q", analysis.Status, media.StorageStatusMissing)
	}
	if analysis.StorageKind != "local" {
		t.Fatalf("storage kind = %q, want local", analysis.StorageKind)
	}
	if analysis.Width != 480 || analysis.Height != 640 || analysis.SizeBytes != 2048 {
		t.Fatalf("technical details = %dx%d/%d, want 480x640/2048", analysis.Width, analysis.Height, analysis.SizeBytes)
	}
	if len(analysis.Colors) != 2 || analysis.Colors[0] != "#112233" || analysis.Colors[1] != "#445566" {
		t.Fatalf("colors = %#v, want the extracted palette", analysis.Colors)
	}
	if analysis.StorageError != "file missing" {
		t.Fatalf("storage error = %q, want file missing", analysis.StorageError)
	}
}

func TestToAssetCatalogAnalysisReturnsEmptyPaletteInsteadOfNil(t *testing.T) {
	analysis := toAssetCatalogAnalysis(media.MediaAsset{ID: "asset-2", Kind: "audio"})

	if analysis.Colors == nil {
		t.Fatal("colors must be an empty array so clients do not need a null check")
	}
	if len(analysis.Colors) != 0 {
		t.Fatalf("colors = %#v, want empty", analysis.Colors)
	}
}
