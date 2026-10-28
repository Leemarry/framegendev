package skill

import (
	"archive/zip"
	"bytes"

	"encoding/json"
	"errors"
	"fmt"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/promptpack"
	"io"
	"path"
	"sort"
	"strings"
)

// Skill pack import limits protect the server from zip bombs and oversized uploads.
const (
	// ImportMaxEntries caps the number of files accepted inside one pack.
	ImportMaxEntries = 200
	// ImportMaxFileBytes caps a single decompressed file.
	ImportMaxFileBytes = 256 * 1024
	// ImportMaxTotalBytes caps the total decompressed payload.
	ImportMaxTotalBytes = 8 * 1024 * 1024
)

// ErrInvalidPack reports a skill pack archive that cannot be installed.
var ErrInvalidPack = errors.New("invalid skill pack")

// ImportFile is one skill Markdown file extracted from a pack archive.
type ImportFile struct {
	// Name is the skill identifier, taken from the directory name.
	Name string
	// Content is the SKILL.md body, optionally with appended reference sections.
	Content string
}

// ImportedSkill describes a skill that was written to the registry.
type ImportedSkill struct {
	Name        string `json:"name"`
	Title       string `json:"title,omitempty"`
	Description string `json:"description"`
	// Updated is true when an existing user skill with the same name was overwritten.
	Updated bool `json:"updated,omitempty"`
}

// ImportSkipped describes a file that was deliberately not installed.
type ImportSkipped struct {
	Path   string `json:"path"`
	Reason string `json:"reason"`
}

// ImportFailed describes a skill that failed validation or writing.
type ImportFailed struct {
	Name   string `json:"name"`
	Reason string `json:"reason"`
}

// ImportResult is the per-skill outcome of installing a pack.
type ImportResult struct {
	PackID    string          `json:"packId"`
	Installed []ImportedSkill `json:"installed"`
	Updated   []ImportedSkill `json:"updated,omitempty"`
	Skipped   []ImportSkipped `json:"skipped,omitempty"`
	Failed    []ImportFailed  `json:"failed,omitempty"`
}

// PackManifest is the subset of manifest.json the importer reads.
type PackManifest struct {
	Runtime promptpack.RuntimePolicy `json:"runtime,omitempty"`
	Name    string                   `json:"name"`
	Version string                   `json:"version"`
}

// ParseSkillPackZip reads a skill pack archive and returns its skill files.
//
// Only skills/<name>/SKILL.md is installed; skills/<name>/references/*.md is
// appended to that skill's body so no authored content is silently dropped.
// Every other entry is reported as skipped.
func ParseSkillPackZip(data []byte) ([]ImportFile, string, []ImportSkipped, error) {
	return parseSkillPackZip(data, nil)
}

func parseSkillPackZip(data []byte, manifestOut *PackManifest) ([]ImportFile, string, []ImportSkipped, error) {
	reader, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, "", nil, fmt.Errorf("%w: 无法读取 zip（%v）", ErrInvalidPack, err)
	}
	if len(reader.File) > ImportMaxEntries {
		return nil, "", nil, fmt.Errorf("%w: 条目 %d 超过上限 %d", ErrInvalidPack, len(reader.File), ImportMaxEntries)
	}

	var totalBytes uint64
	skillBodies := map[string]string{}
	references := map[string][]string{}
	var skipped []ImportSkipped
	packID := ""

	// Sort for deterministic output and deterministic reference ordering.
	files := append([]*zip.File(nil), reader.File...)
	sort.Slice(files, func(i, j int) bool { return files[i].Name < files[j].Name })

	for _, file := range files {
		if file.FileInfo().IsDir() {
			continue
		}
		clean, err := cleanArchivePath(file.Name)
		if err != nil {
			return nil, "", nil, err
		}
		if file.UncompressedSize64 > ImportMaxFileBytes {
			return nil, "", nil, fmt.Errorf("%w: %s 解压后 %d 字节，超过单文件上限 %d", ErrInvalidPack, clean, file.UncompressedSize64, ImportMaxFileBytes)
		}
		totalBytes += file.UncompressedSize64
		if totalBytes > ImportMaxTotalBytes {
			return nil, "", nil, fmt.Errorf("%w: 解压总量超过 %d 字节", ErrInvalidPack, ImportMaxTotalBytes)
		}

		body, err := readZipEntry(file, ImportMaxFileBytes)
		if err != nil {
			return nil, "", nil, fmt.Errorf("%w: 读取 %s 失败（%v）", ErrInvalidPack, clean, err)
		}

		switch {
		case path.Base(clean) == "manifest.json":
			var manifest PackManifest
			if packID != "" {
				return nil, "", nil, fmt.Errorf("%w: multiple manifests", ErrInvalidPack)
			}
			if err := json.Unmarshal(body, &manifest); err != nil || strings.TrimSpace(manifest.Name) == "" {
				return nil, "", nil, fmt.Errorf("%w: invalid manifest", ErrInvalidPack)
			}
			if manifestOut != nil {
				*manifestOut = manifest
			}
			if manifest.Name != "" {
				packID = manifest.Name
				if manifest.Version != "" {
					packID = manifest.Name + "@" + manifest.Version
				}
			}
		case isSkillMainFile(clean):
			name := skillNameFromPath(clean)
			if _, exists := skillBodies[name]; exists {
				return nil, "", nil, fmt.Errorf("%w: duplicate skill %s", ErrInvalidPack, name)
			}
			skillBodies[name] = string(body)
		case isSkillReferenceFile(clean):
			name := skillNameFromPath(clean)
			references[name] = append(references[name], string(body))
		default:
			skipped = append(skipped, ImportSkipped{Path: clean, Reason: "不是技能文件，已忽略"})
		}
	}

	if len(skillBodies) == 0 {
		return nil, "", nil, fmt.Errorf("%w: 压缩包里没有 skills/<name>/SKILL.md", ErrInvalidPack)
	}

	names := make([]string, 0, len(skillBodies))
	for name := range skillBodies {
		names = append(names, name)
	}
	sort.Strings(names)

	result := make([]ImportFile, 0, len(names))
	for _, name := range names {
		body := skillBodies[name]
		if extra := references[name]; len(extra) > 0 {
			body = appendReferences(body, extra)
		}
		result = append(result, ImportFile{Name: name, Content: body})
	}
	return result, packID, skipped, nil
}

// cleanArchivePath rejects absolute paths and traversal segments.
func cleanArchivePath(name string) (string, error) {
	normalized := strings.ReplaceAll(name, "\\", "/")
	normalized = strings.TrimPrefix(normalized, "./")
	if normalized == "" {
		return "", fmt.Errorf("%w: 空路径", ErrInvalidPack)
	}
	if strings.HasPrefix(normalized, "/") {
		return "", fmt.Errorf("%w: 不允许绝对路径 %q", ErrInvalidPack, name)
	}
	for _, segment := range strings.Split(normalized, "/") {
		if segment == ".." {
			return "", fmt.Errorf("%w: 不允许路径穿越 %q", ErrInvalidPack, name)
		}
	}
	cleaned := path.Clean(normalized)
	if cleaned == "." || strings.HasPrefix(cleaned, "../") {
		return "", fmt.Errorf("%w: 非法路径 %q", ErrInvalidPack, name)
	}
	return cleaned, nil
}

func readZipEntry(file *zip.File, limit int64) ([]byte, error) {
	reader, err := file.Open()
	if err != nil {
		return nil, err
	}
	defer func() { _ = reader.Close() }()
	buffer, err := io.ReadAll(io.LimitReader(reader, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(buffer)) > limit {
		return nil, fmt.Errorf("超过单文件上限 %d 字节", limit)
	}
	return buffer, nil
}

// isSkillMainFile matches both "skills/<name>/SKILL.md" and any prefixed variant
// (packs normally nest everything under "<pack>/skills/...").
func isSkillMainFile(clean string) bool {
	segments := strings.Split(clean, "/")
	if len(segments) < 3 {
		return false
	}
	if segments[len(segments)-1] != "SKILL.md" {
		return false
	}
	return segments[len(segments)-3] == "skills"
}

func isSkillReferenceFile(clean string) bool {
	segments := strings.Split(clean, "/")
	if len(segments) < 4 {
		return false
	}
	if !strings.HasSuffix(clean, ".md") {
		return false
	}
	return segments[len(segments)-2] == "references"
}

func skillNameFromPath(clean string) string {
	segments := strings.Split(clean, "/")
	for index := len(segments) - 1; index >= 0; index-- {
		if segments[index] == "skills" && index+1 < len(segments) {
			return segments[index+1]
		}
	}
	return ""
}

func appendReferences(body string, references []string) string {
	var builder strings.Builder
	builder.WriteString(strings.TrimRight(body, "\n"))
	for _, reference := range references {
		builder.WriteString("\n\n---\n\n")
		builder.WriteString(strings.TrimSpace(reference))
		builder.WriteString("\n")
	}
	return builder.String()
}
