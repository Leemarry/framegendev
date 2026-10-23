package app

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"

	browserdata "github.com/mediago-dev/mediago-drama/services/server/internal/service/browserdata"
	servicemedia "github.com/mediago-dev/mediago-drama/services/server/internal/service/media"
)

// browserAssetImporter copies a browser download into the existing media
// library. It deliberately reuses MediaAssets instead of writing a second
// storage layout.
type browserAssetImporter struct {
	media *servicemedia.MediaAssets
}

func (importer browserAssetImporter) ImportFile(ctx context.Context, request browserdata.AssetImportRequest) (string, error) {
	if importer.media == nil {
		return "", errors.New("media asset service is unavailable")
	}
	sourcePath := strings.TrimSpace(request.SourcePath)
	file, err := os.Open(sourcePath)
	if err != nil {
		return "", fmt.Errorf("opening downloaded file: %w", err)
	}
	defer file.Close()

	folderID := strings.TrimSpace(request.FolderID)
	if folderID == "__global__" || folderID == "library" {
		folderID = ""
	}
	asset, err := importer.media.SaveFileWithOptions(
		ctx,
		file,
		request.FileName,
		request.MIMEType,
		"",
		servicemedia.MediaAssetSaveOptions{
			ProjectID:       strings.TrimSpace(request.ProjectID),
			LibraryFolderID: folderID,
			Source:          servicemedia.MediaSourceImported,
		},
	)
	if err != nil {
		return "", err
	}
	return asset.ID, nil
}
