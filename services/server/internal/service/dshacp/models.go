package dshacp

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// modelConfigID is the ACP config option id used for model selection.
const modelConfigID = "model"

// Model is one selectable model declared by the DSH profile.
type Model struct {
	ID   string
	Name string
	// Efforts are the reasoning levels this model accepts, in profile order.
	// The levels are per-model, not global: the profile can offer high/max on
	// one relay's model and add xhigh on another's, so a flat list would let
	// the picker send a level the selected model rejects.
	Efforts []string
}

// ModelDefaults is what the profile uses when nothing is overridden.
type ModelDefaults struct {
	Provider string
	Model    string
	// Reasoning is the profile's own default reasoning level. It matters for
	// display: a picker that started on the first declared level would claim
	// the run is on "off" while the profile actually runs "high".
	Reasoning string
}

// ProfileCatalog reports the composed profile config of the DSH CLI.
type ProfileCatalog interface {
	DumpConfig(context.Context) (string, error)
}

// DumpConfig runs `dsh --profile X --patch <providers> --dump-config` and
// returns the composed YAML. The provider overlay is the DSH app's own list, so
// the dump — and everything derived from it: routes, credential names, models —
// describes the configuration the user actually edits, not a stale copy. The
// result is cached: the dump is the single source of truth for models and
// required credential names, and it must not be re-run for every turn.
func (runner *CLIRunner) DumpConfig(ctx context.Context) (string, error) {
	runner.dumpOnce.Do(func() {
		runner.dump, runner.dumpErr = runner.dumpConfigOnce(ctx)
	})
	return runner.dump, runner.dumpErr
}

func (runner *CLIRunner) dumpConfigOnce(ctx context.Context) (string, error) {
	command := strings.TrimSpace(runner.Command)
	if command == "" {
		return "", fmt.Errorf("dsh command is empty")
	}
	profile := strings.TrimSpace(runner.Profile)
	if profile == "" {
		profile = "headless"
	}

	overlay, err := runner.providerOverlay()
	if err != nil {
		return "", err
	}
	patchPath, cleanupPatch, err := writeProviderOverlayPatch(overlay)
	if err != nil {
		return "", err
	}
	defer cleanupPatch()
	args := []string{"--profile", profile}
	if patchPath != "" {
		args = append(args, "--patch", patchPath)
	}
	args = append(args, "--dump-config")

	cmd := newDSHCommand(ctx, command, args)
	cmd.Env = runner.environ()
	var stdout bytes.Buffer
	var stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		return "", fmt.Errorf("dsh --dump-config: %w: %s", err, strings.TrimSpace(stderr.String()))
	}
	return stdout.String(), nil
}

// ParseModels extracts the selectable models and the profile defaults from a
// `--dump-config` dump. The current provider is read as well: the
// agent-default-model plugin validates `provider` as a required field, so an
// overlay that only sets `model` fails activation and takes the whole harness
// down with it.
func ParseModels(config string) ([]Model, ModelDefaults) {
	lines := strings.Split(config, "\n")
	defaults := findModelDefaults(lines)
	models := findDeclaredModels(lines)
	if defaults.Model == "" && len(models) > 0 {
		defaults.Model = models[0].ID
	}
	return models, defaults
}

// findModelDefaults reads the agent-default-model entry only. It stops at the
// next profile entry: other entries declare their own `provider`/`model` keys
// (the headless runner uses `provider: spawn`), and sliding past the entry
// boundary would pick those up and produce an overlay that DSH rejects with
// NO_ADAPTER.
func findModelDefaults(lines []string) ModelDefaults {
	defaults := ModelDefaults{}
	entryIndent := -1
	for _, raw := range lines {
		line := strings.TrimRight(raw, "\r")
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		indent := len(line) - len(strings.TrimLeft(line, " "))
		if entryIndent < 0 {
			if strings.HasPrefix(trimmed, "- id: agent-default-model") {
				entryIndent = indent
			}
			continue
		}
		// A sibling entry ends the block.
		if indent <= entryIndent && strings.HasPrefix(trimmed, "- ") {
			entryIndent = -1
			continue
		}
		if strings.HasPrefix(trimmed, "provider:") {
			defaults.Provider = unquoteYAML(strings.TrimSpace(strings.TrimPrefix(trimmed, "provider:")))
			continue
		}
		if strings.HasPrefix(trimmed, "model:") {
			defaults.Model = unquoteYAML(strings.TrimSpace(strings.TrimPrefix(trimmed, "model:")))
			continue
		}
		if strings.HasPrefix(trimmed, "reasoningEffort:") {
			defaults.Reasoning = unquoteYAML(strings.TrimSpace(strings.TrimPrefix(trimmed, "reasoningEffort:")))
		}
	}
	return defaults
}

func findDeclaredModels(lines []string) []Model {
	models := make([]Model, 0, 4)
	seen := map[string]struct{}{}
	blockIndent := -1
	for _, raw := range lines {
		line := strings.TrimRight(raw, "\r")
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		indent := len(line) - len(strings.TrimLeft(line, " "))
		if blockIndent >= 0 {
			if indent <= blockIndent {
				blockIndent = -1
			}
		}
		if trimmed == "models:" {
			blockIndent = indent
			continue
		}
		if blockIndent < 0 || !strings.HasPrefix(trimmed, "- id:") {
			continue
		}
		id := unquoteYAML(strings.TrimSpace(strings.TrimPrefix(trimmed, "- id:")))
		if id == "" {
			continue
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		models = append(models, Model{ID: id, Name: id})
	}
	return models
}

func unquoteYAML(value string) string {
	value = strings.TrimSpace(value)
	value = strings.Trim(value, `"'`)
	return strings.TrimSpace(value)
}

// modelPatch renders the --patch overlay that overrides the default model.
// `provider` is required by the plugin's config schema, so it always travels
// with the model; omitting it makes the plugin fail validation and the whole
// harness refuses to start.
func modelPatch(provider, model, reasoning string) string {
	var builder strings.Builder
	fmt.Fprintf(&builder, "- id: agent-default-model\n  config:\n    provider: %s\n    model: %s\n",
		strings.TrimSpace(provider),
		strings.TrimSpace(model),
	)
	if effort := strings.TrimSpace(reasoning); effort != "" {
		fmt.Fprintf(&builder, "    reasoningEffort: %s\n", effort)
	}
	return builder.String()
}

// writeModelPatch materialises the overlay file and returns its path plus a
// cleanup function. An empty model, or a model without a known provider, means
// "use the profile default" — we refuse to write a patch that would fail
// validation and break every run.
func writeModelPatch(provider, model, reasoning string) (string, func(), error) {
	model = strings.TrimSpace(model)
	provider = strings.TrimSpace(provider)
	if model == "" || provider == "" {
		return "", func() {}, nil
	}
	dir, err := os.MkdirTemp("", "dsh-model-patch-")
	if err != nil {
		return "", func() {}, fmt.Errorf("creating model patch dir: %w", err)
	}
	cleanup := func() { _ = os.RemoveAll(dir) }
	path := filepath.Join(dir, "model.yml")
	patch := modelPatch(provider, model, reasoning)
	if err := os.WriteFile(path, []byte(patch), 0o600); err != nil {
		cleanup()
		return "", func() {}, fmt.Errorf("writing model patch: %w", err)
	}
	return path, cleanup, nil
}
