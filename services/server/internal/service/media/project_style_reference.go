package media

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/shared"
)

// SnapshotProjectStyleReference captures a verified, portable reference without
// moving or rewriting the user's image.
func (store *MediaAssets) SnapshotProjectStyleReference(projectID, assetID string) (mediamcp.ProjectStyleAssetReference, error) {
	if store == nil || store.initErr != nil {
		return mediamcp.ProjectStyleAssetReference{}, fmt.Errorf("素材库不可用")
	}
	asset, found, err := store.Get(assetID)
	if err != nil {
		return mediamcp.ProjectStyleAssetReference{}, err
	}
	if !found || asset.TrashedAt != "" || asset.Kind != MediaKindImage || asset.ProjectID != projectID {
		return mediamcp.ProjectStyleAssetReference{}, fmt.Errorf("请先将有效图片导入当前项目")
	}
	reference := mediamcp.ProjectStyleAssetReference{AssetID: asset.ID, RelativePath: asset.RelativePath, Filename: asset.Filename, MIMEType: asset.MIMEType}
	_, hash, _, err := store.verifyProjectStyleFile(projectID, reference)
	if err != nil {
		return mediamcp.ProjectStyleAssetReference{}, err
	}
	reference.SHA256 = hash
	return reference, nil
}

// RestoreProjectStyleReference resolves or re-registers a verified packaged
// reference. It never overwrites an existing asset or changes the source file.
func (store *MediaAssets) RestoreProjectStyleReference(projectID string, reference mediamcp.ProjectStyleAssetReference) (string, error) {
	if store == nil || store.initErr != nil {
		return "", fmt.Errorf("素材库不可用")
	}
	path, hash, size, err := store.verifyProjectStyleFile(projectID, reference)
	if err != nil {
		return "", err
	}
	if reference.SHA256 == "" || !strings.EqualFold(reference.SHA256, hash) {
		return "", fmt.Errorf("风格参考图内容已变化，未自动关联")
	}
	store.mu.Lock()
	defer store.mu.Unlock()
	existing, err := store.repo.GetMediaAsset(reference.AssetID)
	if err != nil && !repository.IsRecordNotFound(err) {
		return "", err
	}
	idAvailable := repository.IsRecordNotFound(err)
	if err == nil && domain.StringValue(existing.ProjectID) == projectID {
		if existing.TrashedAt != nil {
			return "", fmt.Errorf("风格参考图已移入回收站，请先恢复")
		}
		if filepath.Clean(filepath.FromSlash(existing.RelPath)) != filepath.Clean(filepath.FromSlash(reference.RelativePath)) {
			return "", fmt.Errorf("风格参考图编号指向了不同文件")
		}
		if existing.Kind != MediaKindImage {
			return "", fmt.Errorf("风格参考素材不是图片")
		}
		return existing.ID, nil
	}
	models, err := store.repo.ListMediaAssetsByProjectPath(projectID, filepath.ToSlash(filepath.Clean(filepath.FromSlash(reference.RelativePath))))
	if err != nil {
		return "", err
	}
	for _, model := range models {
		if filepath.Clean(filepath.FromSlash(model.RelPath)) == filepath.Clean(filepath.FromSlash(reference.RelativePath)) {
			if model.TrashedAt != nil {
				return "", fmt.Errorf("风格参考图已移入回收站，请先恢复")
			}
			if model.Kind != MediaKindImage {
				return "", fmt.Errorf("风格参考文件已被登记为其他类型")
			}
			return model.ID, nil
		}
	}
	id := reference.AssetID
	if !idAvailable {
		id, err = shared.RandomID("asset")
		if err != nil {
			return "", fmt.Errorf("分配参考素材编号: %w", err)
		}
	}
	now := time.Now()
	model := mediaAssetModel{ID: id, ProjectID: domain.StringPtr(projectID), Kind: MediaKindImage, Filename: shared.SafeFilename(reference.Filename), MIMEType: shared.DetectFileMIMEType(path), SizeBytes: size, RelPath: filepath.ToSlash(reference.RelativePath), URL: "/api/v1/media-assets/" + url.PathEscape(id) + "/content", ContentHash: hash, Source: MediaSourceImported, StorageStatus: StorageStatusReady, CreatedAt: now, UpdatedAt: now}
	metadata := enrichImageMetadata(MediaAsset{FilePath: path})
	model.Width, model.Height, model.ColorsJSON, model.MetadataStatus = metadata.Width, metadata.Height, imagePaletteJSON(metadata.Colors), metadata.MetadataStatus
	if err := store.repo.CreateMediaAsset(model); err != nil {
		return "", fmt.Errorf("恢复风格参考素材记录: %w", err)
	}
	return id, nil
}

func (store *MediaAssets) verifyProjectStyleFile(projectID string, reference mediamcp.ProjectStyleAssetReference) (string, string, int64, error) {
	if strings.TrimSpace(reference.AssetID) == "" || strings.TrimSpace(projectID) == "" {
		return "", "", 0, fmt.Errorf("风格参考图缺少项目或素材编号")
	}
	rel := filepath.Clean(filepath.FromSlash(reference.RelativePath))
	if filepath.IsAbs(rel) || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || !strings.HasPrefix(filepath.ToSlash(rel), "library/") {
		return "", "", 0, fmt.Errorf("风格参考图路径不在项目素材目录内")
	}
	projectDir, err := store.projectDir(projectID)
	if err != nil || projectDir == "" {
		return "", "", 0, fmt.Errorf("项目目录不可用: %v", err)
	}
	root, err := filepath.EvalSymlinks(filepath.Join(projectDir, "library"))
	if err != nil {
		return "", "", 0, fmt.Errorf("读取项目素材目录: %w", err)
	}
	path, err := filepath.EvalSymlinks(filepath.Join(projectDir, rel))
	if err != nil {
		return "", "", 0, fmt.Errorf("读取风格参考图: %w", err)
	}
	inside, err := pathWithinRoot(path, root)
	if err != nil || !inside {
		return "", "", 0, fmt.Errorf("风格参考图路径不在项目素材目录内")
	}
	file, err := os.Open(path)
	if err != nil {
		return "", "", 0, fmt.Errorf("打开风格参考图: %w", err)
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() <= 0 || info.Size() > MaxMediaAssetUploadSize {
		return "", "", 0, fmt.Errorf("风格参考图文件不可用")
	}
	if !strings.HasPrefix(shared.DetectFileMIMEType(path), "image/") {
		return "", "", 0, fmt.Errorf("风格参考文件不是图片")
	}
	hasher := sha256.New()
	if _, err := io.Copy(hasher, file); err != nil {
		return "", "", 0, fmt.Errorf("读取风格参考图内容: %w", err)
	}
	return path, hex.EncodeToString(hasher.Sum(nil)), info.Size(), nil
}
