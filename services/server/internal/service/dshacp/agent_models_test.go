package dshacp

import (
	"context"
	"strings"
	"testing"

	acp "github.com/coder/acp-go-sdk"
)

// fakeCatalogRunner is a CommandRunner that also exposes a profile dump.
type fakeCatalogRunner struct {
	fakeRunner
	dump     string
	dumpErr  error
	dumpCall int
}

func (runner *fakeCatalogRunner) DumpConfig(context.Context) (string, error) {
	runner.dumpCall++
	return runner.dump, runner.dumpErr
}

// pinCatalog caches a catalog and a fixed route-usability rule on the agent, so
// a test never reads the real credential store: which relays resolve is a
// property of the machine, not of the code under test.
func pinCatalog(agent *Agent, dump string, available func(string) bool, selection Selection) {
	agent.catalog = ParseCatalog(dump)
	agent.selection = selection
	agent.available = available
	agent.catalogOnce.Do(func() {})
}

// allRoutesAvailable is the usual stub: every declared key resolves.
func allRoutesAvailable(string) bool { return true }

func TestNewSessionAdvertisesModels(t *testing.T) {
	agent := NewAgent(&fakeCatalogRunner{dump: realProfileDump})
	pinCatalog(agent, realProfileDump, allRoutesAvailable, Selection{
		Route:  "sub2api",
		Model:  "deepseek-v4.1-flash",
		Models: mustProviderModels(t, realProfileDump, "sub2api"),
	})

	response, err := agent.NewSession(context.Background(), acp.NewSessionRequest{Cwd: t.TempDir()})
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}
	if len(response.ConfigOptions) == 0 {
		t.Fatal("ConfigOptions is empty, want a model selector")
	}
	selectOption := response.ConfigOptions[0].Select
	if selectOption == nil || selectOption.Category == nil {
		t.Fatalf("config option = %#v, want a select with a category", response.ConfigOptions[0])
	}
	if *selectOption.Category != acp.SessionConfigOptionCategoryModel {
		t.Fatalf("category = %q, want model", *selectOption.Category)
	}
	// The picker value carries its route, so the client can show which relay a
	// model came from and send it back unambiguously.
	if string(selectOption.CurrentValue) != "sub2api/deepseek-v4.1-flash" {
		t.Fatalf("current value = %q, want the profile default with its route", selectOption.CurrentValue)
	}
	if selectOption.Options.Grouped == nil {
		t.Fatalf("options = %#v, want one group per provider", selectOption.Options)
	}
	groups := *selectOption.Options.Grouped
	if len(groups) != 1 || groups[0].Name != "Sub2API DeepSeek" {
		t.Fatalf("groups = %#v, want the single declared provider", groups)
	}
	if len(groups[0].Options) != 3 {
		t.Fatalf("group options = %#v, want the three profile models", groups[0].Options)
	}
}

func TestNewSessionWithoutCatalogSkipsModelSelector(t *testing.T) {
	agent := NewAgent(&fakeRunner{})

	response, err := agent.NewSession(context.Background(), acp.NewSessionRequest{Cwd: t.TempDir()})
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}
	if len(response.ConfigOptions) != 0 {
		t.Fatalf("ConfigOptions = %#v, want none when the runner has no profile dump", response.ConfigOptions)
	}
}

func TestSetSessionConfigOptionStoresModel(t *testing.T) {
	agent := NewAgent(&fakeCatalogRunner{dump: realProfileDump})
	pinCatalog(agent, realProfileDump, allRoutesAvailable, Selection{
		Route:  "sub2api",
		Model:  "deepseek-v4.1-flash",
		Models: mustProviderModels(t, realProfileDump, "sub2api"),
	})
	response, err := agent.NewSession(context.Background(), acp.NewSessionRequest{Cwd: t.TempDir()})
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}

	_, err = agent.SetSessionConfigOption(context.Background(), acp.SetSessionConfigOptionRequest{
		ValueId: &acp.SetSessionConfigOptionValueId{
			SessionId: response.SessionId,
			ConfigId:  acp.SessionConfigId(modelConfigID),
			Value:     acp.SessionConfigValueId("sub2api/deepseek-v4-pro"),
		},
	})
	if err != nil {
		t.Fatalf("SetSessionConfigOption() error = %v", err)
	}
	state, ok := agent.session(response.SessionId)
	if !ok {
		t.Fatal("session state disappeared")
	}
	if got := state.selectedModel(); got != "sub2api/deepseek-v4-pro" {
		t.Fatalf("selectedModel() = %q, want sub2api/deepseek-v4-pro", got)
	}
}

// TestSetSessionConfigOptionRefusesUnusableProvider pins the guard behind the
// "unavailable" marker in the picker: a relay with no credential is listed so the
// user can see it exists, but selecting it would fail the turn with
// MISSING_CREDENTIAL, so it is rejected with the missing key named.
func TestSetSessionConfigOptionRefusesUnusableProvider(t *testing.T) {
	agent := NewAgent(&fakeCatalogRunner{dump: realProfileDump})
	pinCatalog(agent, realProfileDump, func(string) bool { return false }, Selection{
		Route:  "sub2api",
		Model:  "deepseek-v4.1-flash",
		Models: mustProviderModels(t, realProfileDump, "sub2api"),
	})
	response, err := agent.NewSession(context.Background(), acp.NewSessionRequest{Cwd: t.TempDir()})
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}

	_, err = agent.SetSessionConfigOption(context.Background(), acp.SetSessionConfigOptionRequest{
		ValueId: &acp.SetSessionConfigOptionValueId{
			SessionId: response.SessionId,
			ConfigId:  acp.SessionConfigId(modelConfigID),
			Value:     acp.SessionConfigValueId("sub2api/deepseek-v4-pro"),
		},
	})
	if err == nil {
		t.Fatal("SetSessionConfigOption accepted a provider with no credential")
	}
	if !strings.Contains(err.Error(), "SUB2API_API_KEY") {
		t.Fatalf("err = %v, want it to name the missing key", err)
	}
}

// mustProviderModels reads one route's models from a dump, for test fixtures.
func mustProviderModels(t *testing.T, dump, route string) []Model {
	t.Helper()
	catalog := ParseCatalog(dump)
	provider, ok := catalog.provider(route)
	if !ok {
		t.Fatalf("dump declares no route %q", route)
	}
	return provider.Models
}

func TestSetSessionConfigOptionRejectsUnknownModel(t *testing.T) {
	agent := NewAgent(&fakeCatalogRunner{dump: realProfileDump})
	pinCatalog(agent, realProfileDump, allRoutesAvailable, Selection{
		Route:  "sub2api",
		Model:  "deepseek-v4.1-flash",
		Models: mustProviderModels(t, realProfileDump, "sub2api"),
	})
	response, err := agent.NewSession(context.Background(), acp.NewSessionRequest{Cwd: t.TempDir()})
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}

	_, err = agent.SetSessionConfigOption(context.Background(), acp.SetSessionConfigOptionRequest{
		ValueId: &acp.SetSessionConfigOptionValueId{
			SessionId: response.SessionId,
			ConfigId:  acp.SessionConfigId(modelConfigID),
			Value:     acp.SessionConfigValueId("gpt-9"),
		},
	})
	if err == nil || !strings.Contains(err.Error(), "unknown model") {
		t.Fatalf("err = %v, want an unknown-model error", err)
	}
}

func TestSetSessionConfigOptionIgnoresUnhandledConfigIDs(t *testing.T) {
	agent := NewAgent(&fakeCatalogRunner{dump: realProfileDump})
	pinCatalog(agent, realProfileDump, allRoutesAvailable, Selection{
		Route:  "sub2api",
		Model:  "deepseek-v4.1-flash",
		Models: mustProviderModels(t, realProfileDump, "sub2api"),
	})
	response, err := agent.NewSession(context.Background(), acp.NewSessionRequest{Cwd: t.TempDir()})
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}

	// An empty request carries no value at all and must be a no-op.
	if _, err := agent.SetSessionConfigOption(context.Background(), acp.SetSessionConfigOptionRequest{}); err != nil {
		t.Fatalf("SetSessionConfigOption(empty) error = %v", err)
	}
	// A control this adapter does not own (e.g. permission) must be ignored
	// rather than rejected or mistaken for a model.
	if _, err := agent.SetSessionConfigOption(context.Background(), acp.SetSessionConfigOptionRequest{
		ValueId: &acp.SetSessionConfigOptionValueId{
			SessionId: response.SessionId,
			ConfigId:  acp.SessionConfigId("permission"),
			Value:     acp.SessionConfigValueId("plan"),
		},
	}); err != nil {
		t.Fatalf("SetSessionConfigOption(permission) error = %v", err)
	}
	state, ok := agent.session(response.SessionId)
	if !ok {
		t.Fatal("session state disappeared")
	}
	if got := state.selectedModel(); got != "" {
		t.Fatalf("selectedModel() = %q, want it untouched by an unhandled control", got)
	}
}

// reasoningDump adds the per-model reasoning levels the real profile carries.
const reasoningDump = `- id: agent-default-model
  name: '@deepseek-ai/dsh-agent-default-model'
  config:
    provider: token6688
    model: deepseek-v4.1-flash
    reasoningEffort: high
- id: llm-pi-ai
  name: '@deepseek-ai/dsh-llm-pi-ai'
  config:
    providers:
      token6688:
        displayName: token6688
        apiKeyEnv: TOKEN6688_API_KEY
        models:
          - id: deepseek-v4.1-flash
            name: deepseek-v4.1-flash
            reasoningEfforts:
              off: null
              low: low
              medium: medium
              high: high
              max: max
          - id: deepseek-v4-pro-0813
            name: deepseek-v4-pro-0813
      kkrich:
        displayName: kkrich
        apiKeyEnv: KKRICH_API_KEY
        models:
          - id: deepseek-v4.1-flash
            name: deepseek-v4.1-flash
            reasoningEfforts:
              off: null
              low: low
              high: high
              xhigh: xhigh
`

// TestParseProvidersReadsPerModelReasoningLevels pins that levels belong to the
// model that declares them: the same model id can carry different levels on
// different relays, so one flattened list would offer levels a relay rejects.
func TestParseProvidersReadsPerModelReasoningLevels(t *testing.T) {
	catalog := ParseCatalog(reasoningDump)

	token, ok := catalog.provider("token6688")
	if !ok {
		t.Fatal("token6688 missing from the catalog")
	}
	flash, ok := modelByID(token.Models, "deepseek-v4.1-flash")
	if !ok {
		t.Fatal("deepseek-v4.1-flash missing on token6688")
	}
	if got := strings.Join(flash.Efforts, ","); got != "off,low,medium,high,max" {
		t.Fatalf("token6688 levels = %q", got)
	}
	// A model with no reasoningEfforts block declares no levels at all.
	pro, ok := modelByID(token.Models, "deepseek-v4-pro-0813")
	if !ok {
		t.Fatal("deepseek-v4-pro-0813 missing on token6688")
	}
	if len(pro.Efforts) != 0 {
		t.Fatalf("deepseek-v4-pro-0813 levels = %v, want none", pro.Efforts)
	}
	// kkrich declares a different set for the same model id.
	kkrich, ok := catalog.provider("kkrich")
	if !ok {
		t.Fatal("kkrich missing from the catalog")
	}
	kkrichFlash, ok := modelByID(kkrich.Models, "deepseek-v4.1-flash")
	if !ok {
		t.Fatal("deepseek-v4.1-flash missing on kkrich")
	}
	if got := strings.Join(kkrichFlash.Efforts, ","); got != "off,low,high,xhigh" {
		t.Fatalf("kkrich levels = %q", got)
	}
}

// TestNewSessionOffersReasoningLevelsForTheSelectedModel covers the control the
// user asked about: the level picker must appear, list only levels the selected
// model declares, and start on the profile's own default.
func TestNewSessionOffersReasoningLevelsForTheSelectedModel(t *testing.T) {
	agent := NewAgent(&fakeCatalogRunner{dump: reasoningDump})
	pinCatalog(agent, reasoningDump, allRoutesAvailable, Selection{
		Route: "token6688",
		Model: "deepseek-v4.1-flash",
	})

	response, err := agent.NewSession(context.Background(), acp.NewSessionRequest{Cwd: t.TempDir()})
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}
	effort := findConfigOption(response.ConfigOptions, effortConfigID)
	if effort == nil || effort.Select == nil {
		t.Fatalf("config options = %#v, want a reasoning control", response.ConfigOptions)
	}
	if effort.Select.Category == nil || *effort.Select.Category != acp.SessionConfigOptionCategoryThoughtLevel {
		t.Fatalf("category = %v, want thought_level so the client renders it as the level picker", effort.Select.Category)
	}
	if effort.Select.Options.Ungrouped == nil {
		t.Fatalf("options = %#v, want a flat level list", effort.Select.Options)
	}
	if got := len(*effort.Select.Options.Ungrouped); got != 5 {
		t.Fatalf("level count = %d, want the five the model declares", got)
	}
	// The profile's own default is "high"; showing the first declared level
	// would claim the turn runs "off" while it actually runs "high".
	if string(effort.Select.CurrentValue) != "high" {
		t.Fatalf("current = %q, want the profile's default level", effort.Select.CurrentValue)
	}
}

// TestReasoningDefaultFallsBackToFirstDeclaredLevel covers a profile that sets
// no default level: the control still has to show something truthful.
func TestReasoningDefaultFallsBackToFirstDeclaredLevel(t *testing.T) {
	withoutDefault := strings.Replace(reasoningDump, "    reasoningEffort: high\n", "", 1)
	agent := NewAgent(&fakeCatalogRunner{dump: withoutDefault})
	pinCatalog(agent, withoutDefault, allRoutesAvailable, Selection{
		Route: "token6688",
		Model: "deepseek-v4.1-flash",
	})

	response, err := agent.NewSession(context.Background(), acp.NewSessionRequest{Cwd: t.TempDir()})
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}
	effort := findConfigOption(response.ConfigOptions, effortConfigID)
	if effort == nil || effort.Select == nil {
		t.Fatalf("config options = %#v, want a reasoning control", response.ConfigOptions)
	}
	if string(effort.Select.CurrentValue) != "off" {
		t.Fatalf("current = %q, want the first declared level", effort.Select.CurrentValue)
	}
}

// TestReasoningChoiceReachesTheTurn pins the whole chain: picking a level must
// survive into RunRequest so the overlay can carry it.
func TestReasoningChoiceReachesTheTurn(t *testing.T) {
	runner := &fakeCatalogRunner{dump: reasoningDump}
	agent := newAgentWithSelection(runner, "token6688", "deepseek-v4.1-flash")
	sessionID := newTestSession(t, agent)

	if _, err := agent.SetSessionConfigOption(context.Background(), acp.SetSessionConfigOptionRequest{
		ValueId: &acp.SetSessionConfigOptionValueId{
			SessionId: sessionID,
			ConfigId:  acp.SessionConfigId(effortConfigID),
			Value:     acp.SessionConfigValueId("max"),
		},
	}); err != nil {
		t.Fatalf("SetSessionConfigOption: %v", err)
	}
	if _, err := agent.Prompt(context.Background(), acp.PromptRequest{
		SessionId: sessionID,
		Prompt:    []acp.ContentBlock{acp.TextBlock("你好")},
	}); err != nil {
		t.Fatalf("Prompt: %v", err)
	}
	if got := runner.requests[0].Reasoning; got != "max" {
		t.Fatalf("Reasoning = %q, want the chosen level", got)
	}
}

// TestReasoningChoiceRejectsLevelTheModelLacks pins that the profile's own list
// is the only authority: a level the selected model does not declare is refused
// instead of being forwarded to a relay that would reject it.
func TestReasoningChoiceRejectsLevelTheModelLacks(t *testing.T) {
	agent := newAgentWithSelection(&fakeCatalogRunner{dump: reasoningDump}, "kkrich", "deepseek-v4.1-flash")
	sessionID := newTestSession(t, agent)

	_, err := agent.SetSessionConfigOption(context.Background(), acp.SetSessionConfigOptionRequest{
		ValueId: &acp.SetSessionConfigOptionValueId{
			SessionId: sessionID,
			ConfigId:  acp.SessionConfigId(effortConfigID),
			Value:     acp.SessionConfigValueId("medium"),
		},
	})
	if err == nil {
		t.Fatal("accepted a level kkrich does not declare for that model")
	}
}

// findConfigOption returns the option with the given id, or nil.
func findConfigOption(options []acp.SessionConfigOption, id string) *acp.SessionConfigOption {
	for index := range options {
		if options[index].Select != nil && string(options[index].Select.Id) == id {
			return &options[index]
		}
	}
	return nil
}

func TestPromptTextKeepsFileReferences(t *testing.T) {
	text := "看下这两个文件"
	linkName := "分镜.md"
	prompt := []acp.ContentBlock{
		{Text: &acp.ContentBlockText{Text: text}},
		{ResourceLink: &acp.ContentBlockResourceLink{
			Name: linkName,
			Uri:  "file:///E:/AI/framegendev/docs/parity/GAP.md",
		}},
		{Resource: &acp.ContentBlockResource{
			Resource: acp.EmbeddedResourceResource{
				TextResourceContents: &acp.TextResourceContents{
					Uri:  "file:///E:/AI/framegendev/AGENTS.md",
					Text: "嵌入内容",
				},
			},
		}},
		{Image: &acp.ContentBlockImage{MimeType: "image/png"}},
	}

	got := promptText(prompt)
	for _, want := range []string{
		text,
		linkName,
		"file:///E:/AI/framegendev/docs/parity/GAP.md",
		"嵌入内容",
		"无法接收内联图片",
	} {
		if !strings.Contains(got, want) {
			t.Fatalf("promptText() = %q, want it to contain %q", got, want)
		}
	}
}

func TestPromptTextSkipsEmptyBlocks(t *testing.T) {
	got := promptText([]acp.ContentBlock{{Text: &acp.ContentBlockText{Text: "   "}}})
	if got != "" {
		t.Fatalf("promptText() = %q, want empty", got)
	}
}
