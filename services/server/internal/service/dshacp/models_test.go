package dshacp

import (
	"os"
	"strings"
	"testing"
)

// realProfileDump is an excerpt of `dsh --profile headless --dump-config`,
// captured from the installed harness. Both the provider model list and the
// agent-default-model block are kept verbatim.
const realProfileDump = `- id: agent-default-model
  name: '@deepseek-ai/dsh-agent-default-model'
  config:
    provider: sub2api
    model: deepseek-v4.1-flash
    personaPrefix: You are a coding agent powered by the {{model}} model.
# == @deepseek-ai/dsh-base
- id: providers
  config:
    providers:
      sub2api:
        displayName: Sub2API DeepSeek
        apiKeyEnv: SUB2API_API_KEY
        api: openai-completions
        baseURL: https://cdn.kittyapi.xyz/v1
        models:
          - id: deepseek-v4-flash
            name: deepseek-v4-flash
          - id: deepseek-v4-pro
            name: deepseek-v4-pro
          - id: deepseek-v4.1-flash
            name: deepseek-v4.1-flash
- id: jobs
  name: '@deepseek-ai/dsh-jobs-local'
`

func TestParseModelsReadsDefaultAndCandidates(t *testing.T) {
	models, defaults := ParseModels(realProfileDump)

	if defaults.Model != "deepseek-v4.1-flash" {
		t.Fatalf("defaults.Model = %q, want deepseek-v4.1-flash", defaults.Model)
	}
	if defaults.Provider != "sub2api" {
		t.Fatalf("defaults.Provider = %q, want sub2api", defaults.Provider)
	}
	want := []string{"deepseek-v4-flash", "deepseek-v4-pro", "deepseek-v4.1-flash"}
	if len(models) != len(want) {
		t.Fatalf("models = %#v, want %v", models, want)
	}
	for index, id := range want {
		if models[index].ID != id {
			t.Fatalf("models[%d].ID = %q, want %q", index, models[index].ID, id)
		}
	}
}

func TestParseModelsIgnoresUnrelatedLists(t *testing.T) {
	dump := `- id: agent-default-model
  config:
    provider: local
    model: model-a
- id: providers
  config:
    models:
      - id: model-a
        name: model-a
- id: jobs
  name: '@deepseek-ai/dsh-jobs-local'
  config:
    extra:
      - id: not-a-model
`
	models, defaults := ParseModels(dump)

	if defaults.Model != "model-a" {
		t.Fatalf("defaults.Model = %q, want model-a", defaults.Model)
	}
	if defaults.Provider != "local" {
		t.Fatalf("defaults.Provider = %q, want local", defaults.Provider)
	}
	if len(models) != 1 || models[0].ID != "model-a" {
		t.Fatalf("models = %#v, want only model-a", models)
	}
}

func TestParseModelsWithoutModelsBlock(t *testing.T) {
	models, defaults := ParseModels("- id: agent-default-model\n  config:\n    provider: p\n    model: only-one\n")
	if defaults.Model != "only-one" {
		t.Fatalf("defaults.Model = %q, want only-one", defaults.Model)
	}
	if len(models) != 0 {
		t.Fatalf("models = %#v, want none", models)
	}
}

func TestParseModelsStopsAtEntryBoundary(t *testing.T) {
	// The headless runner entry declares its own provider. Sliding past the
	// agent-default-model block used to pick `spawn` up as the default provider,
	// and the resulting overlay made DSH die with NO_ADAPTER.
	dump := `- id: agent-default-model
  config:
    provider: sub2api
    model: model-a
- id: headless-runner
  config:
    provider: spawn
    model: something-else
`
	_, defaults := ParseModels(dump)

	if defaults.Provider != "sub2api" {
		t.Fatalf("defaults.Provider = %q, want sub2api (the runner entry must not leak in)", defaults.Provider)
	}
	if defaults.Model != "model-a" {
		t.Fatalf("defaults.Model = %q, want model-a", defaults.Model)
	}
}

func TestWriteModelPatchCreatesOverlayWithProvider(t *testing.T) {
	path, cleanup, err := writeModelPatch("sub2api", "deepseek-v4-pro", "")
	if err != nil {
		t.Fatalf("writeModelPatch() error = %v", err)
	}
	defer cleanup()

	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("ReadFile() error = %v", err)
	}
	content := string(raw)
	// provider 必须一起写：只给 model 会让插件校验失败，整个 harness 起不来。
	for _, want := range []string{
		"- id: agent-default-model",
		"provider: sub2api",
		"model: deepseek-v4-pro",
	} {
		if !strings.Contains(content, want) {
			t.Fatalf("patch = %q, want it to contain %q", content, want)
		}
	}
	// No reasoning chosen means the profile default level must stay untouched.
	if strings.Contains(content, "reasoningEffort") {
		t.Fatalf("patch = %q, want no reasoning override when none was chosen", content)
	}
}

func TestWriteModelPatchCarriesReasoningLevel(t *testing.T) {
	path, cleanup, err := writeModelPatch("token6688", "deepseek-v4.1-flash", "high")
	if err != nil {
		t.Fatalf("writeModelPatch() error = %v", err)
	}
	defer cleanup()

	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("ReadFile() error = %v", err)
	}
	if content := string(raw); !strings.Contains(content, "reasoningEffort: high") {
		t.Fatalf("patch = %q, want the chosen reasoning level", content)
	}
}

func TestWriteModelPatchSkipsEmptyOrProviderlessModel(t *testing.T) {
	cases := []struct {
		name     string
		provider string
		model    string
	}{
		{name: "empty model", provider: "sub2api", model: "   "},
		{name: "unknown provider", provider: "", model: "deepseek-v4-pro"},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			path, cleanup, err := writeModelPatch(testCase.provider, testCase.model, "")
			if err != nil {
				t.Fatalf("writeModelPatch() error = %v", err)
			}
			defer cleanup()
			if path != "" {
				t.Fatalf("path = %q, want no patch so the run keeps working", path)
			}
		})
	}
}
