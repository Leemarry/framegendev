package dshacp

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// desktopPatch is a trimmed copy of the file the DSH app's Models page writes.
const desktopPatch = `# Your patch layer for this dsh profile
- id: ui-chat
  name: "@deepseek-ai/dsh-client-ui-chat"
  config:
    transcriptView: standard
- id: llm-pi-ai
  name: "@deepseek-ai/dsh-llm-pi-ai"
  config:
    providers:
      kkrich:
        displayName: kkrich
        apiKeyEnv: KKRICH_API_KEY
        api: openai-completions
        baseURL: https://api.kkrich.ltd/v1
        models:
          - id: deepseek-v4.1-flash
            name: deepseek-v4.1-flash
            reasoningEfforts:
              off: null
              high: high
      lk888:
        displayName: lk888
        apiKeyEnv: LK888_API_KEY
        api: openai-completions
        baseURL: https://api.lk888.ai/v1
        models:
          - id: deepseek-v4.1-flash
            name: deepseek-v4.1-flash
- id: agent-default-model
  name: "@deepseek-ai/dsh-agent-default-model"
  config:
    provider: lk888
    model: deepseek-v4.1-flash
    reasoningEffort: max
- id: subagent
  name: "@deepseek-ai/dsh-subagent"
  config:
    maxActiveSubagents: 4
`

func TestParseProviderOverlayReadsRoutesAndDefault(t *testing.T) {
	overlay := parseProviderOverlay(desktopPatch, "cordis.patch.yml")

	if overlay.Source != "cordis.patch.yml" {
		t.Fatalf("Source = %q", overlay.Source)
	}
	if want := []string{"kkrich", "lk888"}; !equalStrings(overlay.Routes, want) {
		t.Fatalf("Routes = %v, want %v", overlay.Routes, want)
	}
	if overlay.Default.Provider != "lk888" || overlay.Default.Model != "deepseek-v4.1-flash" {
		t.Fatalf("Default = %+v", overlay.Default)
	}
	if overlay.Default.Reasoning != "max" {
		t.Fatalf("Default.Reasoning = %q, want max", overlay.Default.Reasoning)
	}

	patch := overlay.Patch()
	for _, want := range []string{
		"- id: llm-pi-ai\n  config:\n    providers:\n      kkrich:\n",
		"      lk888:\n",
		"- id: agent-default-model\n  config:\n    provider: lk888\n",
		"    model: deepseek-v4.1-flash\n",
		"    reasoningEffort: max\n",
	} {
		if !strings.Contains(patch, want) {
			t.Fatalf("Patch() missing %q:\n%s", want, patch)
		}
	}
}

func TestParseProviderOverlayKeepsRawExpressions(t *testing.T) {
	raw := `- id: llm-pi-ai
  config:
    providers:
      relay:
        apiKeyEnv: RELAY_API_KEY
        baseURL: !!js >-
          (process.env.RELAY_URL || "https://relay.example/v1")
        models:
          - id: relay-model
`
	overlay := parseProviderOverlay(raw, "x.yml")

	patch := overlay.Patch()
	if !strings.Contains(patch, "baseURL: !!js >-") {
		t.Fatalf("Patch() dropped the !!js tag:\n%s", patch)
	}
	if !strings.Contains(patch, `(process.env.RELAY_URL || "https://relay.example/v1")`) {
		t.Fatalf("Patch() rewrote the expression:\n%s", patch)
	}
	if overlay.Default.Provider != "" {
		t.Fatalf("Default = %+v, want empty without an agent-default-model entry", overlay.Default)
	}
}

func TestParseProviderOverlayDropsDefaultThatNamesAnUndeclaredRoute(t *testing.T) {
	raw := `- id: llm-pi-ai
  config:
    providers:
      kkrich:
        apiKeyEnv: KKRICH_API_KEY
        models:
          - id: deepseek-v4.1-flash
- id: agent-default-model
  config:
    provider: sub2api
    model: deepseek-v4-flash
`
	overlay := parseProviderOverlay(raw, "x.yml")

	if overlay.Default.Provider != "" || overlay.Default.Model != "" {
		t.Fatalf("Default = %+v, want it cleared", overlay.Default)
	}
	if strings.Contains(overlay.Patch(), "agent-default-model") {
		t.Fatalf("Patch() still overrides the default model:\n%s", overlay.Patch())
	}
}

func TestParseProviderOverlayWithoutProviderEntryIsEmpty(t *testing.T) {
	overlay := parseProviderOverlay("- id: subagent\n  config:\n    maxActiveSubagents: 4\n", "x.yml")

	if overlay.Patch() != "" {
		t.Fatalf("Patch() = %q, want empty", overlay.Patch())
	}
	if len(overlay.Routes) != 0 {
		t.Fatalf("Routes = %v, want none", overlay.Routes)
	}
}

func TestParseProviderOverlayNormalisesIndent(t *testing.T) {
	raw := `- id: llm-pi-ai
  config:
    providers:
      relay:
        apiKeyEnv: RELAY_API_KEY
        models:
          - id: relay-model
`
	overlay := parseProviderOverlay(raw, "x.yml")

	// The copied body must land two columns deeper than `providers:` so it is
	// valid YAML under `    providers:` in the generated patch.
	for _, line := range strings.Split(strings.TrimRight(overlay.Providers, "\n"), "\n") {
		if !strings.HasPrefix(line, "      ") {
			t.Fatalf("line %q is not indented for a patch body", line)
		}
	}
}

func TestReadProviderOverlayMissingFileIsNotAnError(t *testing.T) {
	overlay, err := ReadProviderOverlay(t.TempDir())

	if err != nil {
		t.Fatalf("ReadProviderOverlay() error = %v", err)
	}
	if overlay.Patch() != "" {
		t.Fatalf("Patch() = %q, want empty", overlay.Patch())
	}
}

func TestReadProviderOverlayReadsTheDesktopProfile(t *testing.T) {
	home := t.TempDir()
	path := filepath.Join(home, "profiles", "desktop", "cordis.patch.yml")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("creating profile dir: %v", err)
	}
	if err := os.WriteFile(path, []byte(desktopPatch), 0o600); err != nil {
		t.Fatalf("writing profile: %v", err)
	}

	overlay, err := ReadProviderOverlay(home)
	if err != nil {
		t.Fatalf("ReadProviderOverlay() error = %v", err)
	}
	if overlay.Source != path {
		t.Fatalf("Source = %q, want %q", overlay.Source, path)
	}
	if len(overlay.Routes) != 2 {
		t.Fatalf("Routes = %v, want 2", overlay.Routes)
	}
}

func TestReadProviderOverlaySkipsByteOrderMark(t *testing.T) {
	home := t.TempDir()
	path := filepath.Join(home, "profiles", "desktop", "cordis.patch.yml")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("creating profile dir: %v", err)
	}
	if err := os.WriteFile(path, []byte("\ufeff"+desktopPatch), 0o600); err != nil {
		t.Fatalf("writing profile: %v", err)
	}

	overlay, err := ReadProviderOverlay(home)
	if err != nil {
		t.Fatalf("ReadProviderOverlay() error = %v", err)
	}
	if want := []string{"kkrich", "lk888"}; !equalStrings(overlay.Routes, want) {
		t.Fatalf("Routes = %v, want %v", overlay.Routes, want)
	}
}

func TestWriteProviderOverlayPatchSkipsEmptyOverlay(t *testing.T) {
	path, cleanup, err := writeProviderOverlayPatch(ProviderOverlay{})
	defer cleanup()

	if err != nil {
		t.Fatalf("writeProviderOverlayPatch() error = %v", err)
	}
	if path != "" {
		t.Fatalf("path = %q, want empty", path)
	}
}

func TestWriteProviderOverlayPatchWritesPatchFile(t *testing.T) {
	overlay := parseProviderOverlay(desktopPatch, "cordis.patch.yml")
	path, cleanup, err := writeProviderOverlayPatch(overlay)
	defer cleanup()

	if err != nil {
		t.Fatalf("writeProviderOverlayPatch() error = %v", err)
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("reading patch: %v", err)
	}
	if string(raw) != overlay.Patch() {
		t.Fatalf("patch file differs from Patch():\n%s", raw)
	}
}

func equalStrings(got, want []string) bool {
	if len(got) != len(want) {
		return false
	}
	for index := range got {
		if got[index] != want[index] {
			return false
		}
	}
	return true
}
