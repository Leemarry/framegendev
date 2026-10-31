package dshacp

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// desktopProfileRelPath is where the DSH application keeps its own patch layer.
// Its Models page rewrites this file; the project must never write it, or the
// two writers would overwrite each other.
const desktopProfileRelPath = "profiles/desktop/cordis.patch.yml"

// providerEntryID is the profile entry that owns the model routes.
const providerEntryID = "llm-pi-ai"

// defaultModelEntryID is the entry that names the profile's default route/model.
const defaultModelEntryID = "agent-default-model"

// patchProvidersIndent is the column `providers:` lands on inside a patch entry
// (`- id:` + `  config:` + `    providers:`). The copied body is shifted to
// match, so it can be pasted under any entry shape.
const patchProvidersIndent = 4

// ProviderOverlay is the provider list the DSH application owns.
//
// The project used to keep a hand-synced copy in its headless profile, and the
// copy drifted the moment the user edited the app: the app wrote one file, the
// backend read another, and the picker kept advertising relays whose keys were
// long gone. The overlay removes the second source of truth — whatever the app's
// Models page saved is rendered as a `--patch` layer on every dump and every
// turn, so there is exactly one place to edit.
type ProviderOverlay struct {
	// Source is the desktop patch file the providers came from. Empty when the
	// app has not configured any, in which case the profile's own list is used.
	Source string
	// Providers is the raw `providers:` body, already indented for a patch
	// entry. It is copied verbatim so `!!js` expressions, comments and layout
	// survive the round trip.
	Providers string
	// Routes are the provider keys in file order, used for diagnostics.
	Routes []string
	// Default is the app's default route/model. It is cleared when it names a
	// route the overlay does not declare, because DSH validates the pair.
	Default ModelDefaults
}

// ReadProviderOverlay reads the provider list the DSH application saved. A
// missing file, or one without a provider map, is not an error: the caller then
// falls back to the profile's own providers.
func ReadProviderOverlay(home string) (ProviderOverlay, error) {
	path := filepath.Join(dshHome(home), filepath.FromSlash(desktopProfileRelPath))
	raw, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return ProviderOverlay{}, nil
		}
		return ProviderOverlay{}, fmt.Errorf("reading DSH desktop profile %s: %w", path, err)
	}
	// A byte-order mark makes the first `- id:` line unrecognisable to an
	// indentation scan. Windows editors add one readily, so drop it instead of
	// silently reporting "the app has no providers".
	return parseProviderOverlay(strings.TrimPrefix(string(raw), "\ufeff"), path), nil
}

// Patch renders the overlay as a `--patch` layer. An empty string means there is
// nothing to overlay and the profile should boot untouched.
func (overlay ProviderOverlay) Patch() string {
	if strings.TrimSpace(overlay.Providers) == "" {
		return ""
	}
	var builder strings.Builder
	builder.WriteString("- id: " + providerEntryID + "\n  config:\n    providers:\n")
	builder.WriteString(overlay.Providers)
	if !strings.HasSuffix(overlay.Providers, "\n") {
		builder.WriteString("\n")
	}
	if defaults := overlay.Default; defaults.Provider != "" && defaults.Model != "" {
		builder.WriteString("- id: " + defaultModelEntryID + "\n  config:\n")
		fmt.Fprintf(&builder, "    provider: %s\n", yamlScalar(defaults.Provider))
		fmt.Fprintf(&builder, "    model: %s\n", yamlScalar(defaults.Model))
		if defaults.Reasoning != "" {
			fmt.Fprintf(&builder, "    reasoningEffort: %s\n", yamlScalar(defaults.Reasoning))
		}
	}
	return builder.String()
}

// parseProviderOverlay extracts the llm-pi-ai provider map and the default model
// from one desktop patch file.
func parseProviderOverlay(raw, source string) ProviderOverlay {
	lines := strings.Split(raw, "\n")

	entry, entryIndent, ok := findPatchEntry(lines, providerEntryID)
	if !ok {
		return ProviderOverlay{}
	}
	body, bodyIndent, ok := findMappingBody(entry, entryIndent, strings.TrimSuffix(providerMapKey, ":"))
	if !ok {
		return ProviderOverlay{}
	}
	providers := shiftIndent(body, bodyIndent, patchProvidersIndent+2)
	if strings.TrimSpace(providers) == "" {
		return ProviderOverlay{}
	}

	overlay := ProviderOverlay{
		Source:    source,
		Providers: providers,
		Routes:    mappingKeys(body, bodyIndent),
	}
	overlay.Default = parseDefaultModel(lines)
	if !containsExact(overlay.Routes, overlay.Default.Provider) {
		overlay.Default = ModelDefaults{}
	}
	return overlay
}

// findPatchEntry returns the lines of one top-level patch entry and the column
// its `-` marker sits on.
func findPatchEntry(lines []string, id string) ([]string, int, bool) {
	for start := 0; start < len(lines); start++ {
		line := strings.TrimRight(lines[start], "\r")
		trimmed := strings.TrimSpace(line)
		if !strings.HasPrefix(trimmed, "- id:") {
			continue
		}
		if stringValue(strings.TrimPrefix(trimmed, "- id:")) != id {
			continue
		}
		indent := len(line) - len(strings.TrimLeft(line, " "))
		end := start + 1
		for ; end < len(lines); end++ {
			next := strings.TrimRight(lines[end], "\r")
			nextTrimmed := strings.TrimSpace(next)
			if nextTrimmed == "" || strings.HasPrefix(nextTrimmed, "#") {
				continue
			}
			nextIndent := len(next) - len(strings.TrimLeft(next, " "))
			if nextIndent < indent {
				break
			}
			if nextIndent == indent && strings.HasPrefix(nextTrimmed, "- ") {
				break
			}
		}
		return lines[start:end], indent, true
	}
	return nil, 0, false
}

// findMappingBody returns the lines nested under one `<key>:` line of an entry
// and their common indent. Blank lines are dropped: the body is re-emitted as
// YAML, where they carry no meaning.
func findMappingBody(entry []string, entryIndent int, key string) ([]string, int, bool) {
	for index, raw := range entry {
		line := strings.TrimRight(raw, "\r")
		trimmed := strings.TrimSpace(line)
		if trimmed != key+":" {
			continue
		}
		indent := len(line) - len(strings.TrimLeft(line, " "))
		if indent <= entryIndent {
			continue
		}
		body := make([]string, 0, len(entry)-index)
		bodyIndent := -1
		for _, item := range entry[index+1:] {
			item = strings.TrimRight(item, "\r")
			if strings.TrimSpace(item) == "" {
				continue
			}
			itemIndent := len(item) - len(strings.TrimLeft(item, " "))
			if itemIndent <= indent {
				break
			}
			if bodyIndent < 0 {
				bodyIndent = itemIndent
			}
			body = append(body, item)
		}
		if bodyIndent < 0 {
			continue
		}
		return body, bodyIndent, true
	}
	return nil, 0, false
}

// mappingKeys lists the keys of one mapping body at its own level.
func mappingKeys(body []string, bodyIndent int) []string {
	keys := make([]string, 0, len(body))
	for _, raw := range body {
		indent := len(raw) - len(strings.TrimLeft(raw, " "))
		trimmed := strings.TrimSpace(raw)
		if indent != bodyIndent || strings.HasPrefix(trimmed, "- ") || !strings.HasSuffix(trimmed, ":") {
			continue
		}
		key := stringValue(strings.TrimSuffix(trimmed, ":"))
		if key == "" {
			continue
		}
		keys = append(keys, key)
	}
	return keys
}

// parseDefaultModel reads the app's agent-default-model entry.
func parseDefaultModel(lines []string) ModelDefaults {
	entry, entryIndent, ok := findPatchEntry(lines, defaultModelEntryID)
	if !ok {
		return ModelDefaults{}
	}
	body, bodyIndent, ok := findMappingBody(entry, entryIndent, "config")
	if !ok {
		return ModelDefaults{}
	}
	defaults := ModelDefaults{}
	for _, raw := range body {
		indent := len(raw) - len(strings.TrimLeft(raw, " "))
		trimmed := strings.TrimSpace(raw)
		if indent != bodyIndent {
			continue
		}
		switch {
		case strings.HasPrefix(trimmed, "provider:"):
			defaults.Provider = stringValue(strings.TrimPrefix(trimmed, "provider:"))
		case strings.HasPrefix(trimmed, "model:"):
			defaults.Model = stringValue(strings.TrimPrefix(trimmed, "model:"))
		case strings.HasPrefix(trimmed, "reasoningEffort:"):
			defaults.Reasoning = stringValue(strings.TrimPrefix(trimmed, "reasoningEffort:"))
		}
	}
	return defaults
}

// shiftIndent moves a block from one indent column to another, so the copied
// body keeps its relative nesting.
func shiftIndent(lines []string, from, to int) string {
	shift := to - from
	var builder strings.Builder
	for _, line := range lines {
		switch {
		case shift > 0:
			builder.WriteString(strings.Repeat(" ", shift))
			builder.WriteString(line)
		case shift < 0:
			trimmed := line
			for removed := 0; removed < -shift && strings.HasPrefix(trimmed, " "); removed++ {
				trimmed = trimmed[1:]
			}
			builder.WriteString(trimmed)
		default:
			builder.WriteString(line)
		}
		builder.WriteString("\n")
	}
	return builder.String()
}

// yamlScalar renders one scalar the profile may quote. Route and model ids are
// plain in practice; anything unusual is quoted instead of being emitted bare.
func yamlScalar(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return value
	}
	for _, char := range value {
		safe := char == '-' || char == '_' || char == '.' || char == '/' || char == ':' ||
			(char >= '0' && char <= '9') ||
			(char >= 'a' && char <= 'z') ||
			(char >= 'A' && char <= 'Z')
		if !safe {
			return `"` + strings.ReplaceAll(value, `"`, `\"`) + `"`
		}
	}
	return value
}

// containsExact reports whether one string list holds the value verbatim. Route
// names are case-sensitive in DSH, so this deliberately does not reuse the
// case-insensitive containsString used for mode names.
func containsExact(values []string, value string) bool {
	value = strings.TrimSpace(value)
	if value == "" {
		return false
	}
	for _, item := range values {
		if item == value {
			return true
		}
	}
	return false
}

// writeProviderOverlayPatch materialises the overlay and returns its path plus a
// cleanup function. An empty path means "boot the profile untouched".
func writeProviderOverlayPatch(overlay ProviderOverlay) (string, func(), error) {
	patch := overlay.Patch()
	if patch == "" {
		return "", func() {}, nil
	}
	dir, err := os.MkdirTemp("", "dsh-provider-patch-")
	if err != nil {
		return "", func() {}, fmt.Errorf("creating provider patch dir: %w", err)
	}
	cleanup := func() { _ = os.RemoveAll(dir) }
	path := filepath.Join(dir, "providers.yml")
	if err := os.WriteFile(path, []byte(patch), 0o600); err != nil {
		cleanup()
		return "", func() {}, fmt.Errorf("writing provider patch: %w", err)
	}
	return path, cleanup, nil
}
