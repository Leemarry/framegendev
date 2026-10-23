package shared

import (
	"fmt"
	"io"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

const (
	// AssetKindImage identifies image files.
	AssetKindImage = "image"
	// AssetKindVideo identifies video files.
	AssetKindVideo = "video"
	// AssetKindAudio identifies audio files.
	AssetKindAudio = "audio"
	// AssetKindText identifies textual reference files.
	AssetKindText = "text"
	// AssetKindBinary identifies opaque files.
	AssetKindBinary = "binary"
	// AssetKindModel identifies 3D model files (glTF / FBX / OBJ).
	AssetKindModel = "model"
)

// ReadLimited reads up to limit bytes and reports an error when the reader is larger.
func ReadLimited(reader io.Reader, limit int64) ([]byte, error) {
	limited := io.LimitReader(reader, limit+1)
	data, err := io.ReadAll(limited)
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > limit {
		return nil, fmt.Errorf("asset is larger than %d bytes", limit)
	}

	return data, nil
}

// KindFromMIMEType maps a MIME type to the local asset kind taxonomy.
func KindFromMIMEType(mimeType string) string {
	mimeType = NormalizeMIMEType(mimeType)
	switch {
	case strings.HasPrefix(mimeType, "image/"):
		return AssetKindImage
	case strings.HasPrefix(mimeType, "video/"):
		return AssetKindVideo
	case strings.HasPrefix(mimeType, "audio/"):
		return AssetKindAudio
	case mimeType == "model/gltf-binary",
		mimeType == "model/gltf+json",
		mimeType == "model/obj",
		mimeType == "application/x-fbx":
		return AssetKindModel
	case strings.HasPrefix(mimeType, "text/"),
		mimeType == "application/json",
		mimeType == "application/xml":
		return AssetKindText
	default:
		return AssetKindBinary
	}
}

// NormalizeMIMEType strips parameters and lowercases a MIME type.
func NormalizeMIMEType(mimeType string) string {
	return strings.ToLower(strings.TrimSpace(strings.Split(mimeType, ";")[0]))
}

// KindFromFileName maps a file name to the local asset kind taxonomy, covering
// formats whose MIME type is unreliable (.glb/.fbx/.obj usually arrive as
// application/octet-stream).
func KindFromFileName(name string) (string, bool) {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".glb", ".gltf", ".fbx", ".obj", ".stl", ".ply":
		return AssetKindModel, true
	default:
		return "", false
	}
}

// DetectFileMIMEType resolves a file's MIME type by extension, then by sniffing
// the first bytes when the extension is unknown.
func DetectFileMIMEType(path string) string {
	if mimeType := mime.TypeByExtension(strings.ToLower(filepath.Ext(path))); strings.TrimSpace(mimeType) != "" {
		return NormalizeMIMEType(mimeType)
	}
	file, err := os.Open(path)
	if err != nil {
		return "application/octet-stream"
	}
	defer file.Close()

	buffer := make([]byte, 512)
	n, err := file.Read(buffer)
	if err != nil && n == 0 {
		return "application/octet-stream"
	}
	return NormalizeMIMEType(http.DetectContentType(buffer[:n]))
}

// ShouldIgnoreAssetEntry reports whether a scanned directory entry is an
// operating-system or editor artifact that must not be registered as an asset.
func ShouldIgnoreAssetEntry(name string) bool {
	name = strings.TrimSpace(name)
	if name == "" || strings.HasPrefix(name, ".") {
		return true
	}
	lower := strings.ToLower(name)
	if lower == ".ds_store" || lower == "thumbs.db" {
		return true
	}
	if strings.HasSuffix(lower, "~") ||
		strings.HasSuffix(lower, ".tmp") ||
		strings.HasSuffix(lower, ".temp") ||
		strings.HasSuffix(lower, ".swp") ||
		strings.HasSuffix(lower, ".part") {
		return true
	}
	return false
}

// SafeFilename returns a path-safe filename basename.
func SafeFilename(filename string) string {
	filename = strings.TrimSpace(filepath.Base(filename))
	if filename == "." || filename == string(filepath.Separator) {
		return ""
	}

	return strings.Map(func(r rune) rune {
		switch r {
		case '/', '\\', ':', '*', '?', '"', '<', '>', '|':
			return '-'
		default:
			return r
		}
	}, filename)
}

// ExtensionForMIMEType returns a practical file extension for a MIME type.
func ExtensionForMIMEType(mimeType string) string {
	normalized := NormalizeMIMEType(mimeType)
	switch normalized {
	case "text/plain", "text/markdown":
		return ".txt"
	case "audio/mpeg":
		return ".mp3"
	case "audio/mp4", "audio/x-m4a":
		return ".m4a"
	case "audio/wav", "audio/wave", "audio/x-wav":
		return ".wav"
	case "audio/webm":
		return ".webm"
	}
	if extensions, err := mime.ExtensionsByType(normalized); err == nil && len(extensions) > 0 {
		return extensions[0]
	}
	switch normalized {
	case "image/jpeg":
		return ".jpg"
	case "image/png":
		return ".png"
	case "image/webp":
		return ".webp"
	case "video/mp4":
		return ".mp4"
	case "video/webm":
		return ".webm"
	case "application/pdf":
		return ".pdf"
	default:
		return ".bin"
	}
}
