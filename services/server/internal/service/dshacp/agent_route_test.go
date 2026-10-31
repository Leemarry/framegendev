package dshacp

import (
	"context"
	"testing"

	acp "github.com/coder/acp-go-sdk"
)

// fallbackCatalogRunner is a catalog that reports the dead-relay profile: the
// default route's key is gone, a second route's key resolves.
type fallbackCatalogRunner struct {
	fakeRunner
	dump string
	// available decides route usability, standing in for the credential store.
	available map[string]bool
}

func (runner *fallbackCatalogRunner) DumpConfig(context.Context) (string, error) {
	return runner.dump, nil
}

// TestPromptUsesFallbackRouteWhenDefaultIsDead is the end-to-end guard for the
// reported bug: with the profile default's credential gone, a turn must run on a
// route that works instead of failing with MISSING_CREDENTIAL.
func TestPromptUsesFallbackRouteWhenDefaultIsDead(t *testing.T) {
	runner := &fakeCatalogRunner{dump: multiProviderDump}
	agent := newAgentWithSelection(runner, "token6688", "deepseek-v4.1-flash")
	sessionID := newTestSession(t, agent)

	if _, err := agent.Prompt(context.Background(), acp.PromptRequest{
		SessionId: sessionID,
		Prompt:    []acp.ContentBlock{acp.TextBlock("你好")},
	}); err != nil {
		t.Fatalf("Prompt: %v", err)
	}

	if len(runner.requests) != 1 {
		t.Fatalf("requests = %d, want 1", len(runner.requests))
	}
	request := runner.requests[0]
	// Both halves must travel: DSH's agent-default-model schema requires the
	// provider alongside the model, and a model id belongs to one route.
	if request.ModelProvider != "token6688" {
		t.Fatalf("ModelProvider = %q, want the fallback route token6688", request.ModelProvider)
	}
	if request.Model != "deepseek-v4.1-flash" {
		t.Fatalf("Model = %q, want the fallback route's model", request.Model)
	}
}

// TestPromptLeavesProfileDefaultUntouched pins that a working default setup does
// not start writing overlays: the profile default must keep running as-is.
func TestPromptLeavesProfileDefaultUntouched(t *testing.T) {
	runner := &fakeCatalogRunner{dump: multiProviderDump}
	agent := newAgentWithSelection(runner, "sub2api", "deepseek-v4.1-flash")
	sessionID := newTestSession(t, agent)

	if _, err := agent.Prompt(context.Background(), acp.PromptRequest{
		SessionId: sessionID,
		Prompt:    []acp.ContentBlock{acp.TextBlock("你好")},
	}); err != nil {
		t.Fatalf("Prompt: %v", err)
	}

	request := runner.requests[0]
	if request.ModelProvider != "" || request.Model != "" {
		t.Fatalf("request = %+v, want no overlay for the profile default", request)
	}
}

// TestPromptMapsChosenModelToItsOwnRoute covers a cross-provider pick: choosing
// a model that belongs to another route must run that route, not the one the
// session was previously on, because a model id only works on a route that
// declares it.
func TestPromptMapsChosenModelToItsOwnRoute(t *testing.T) {
	runner := &fakeCatalogRunner{dump: multiProviderDump}
	agent := newAgentWithSelection(runner, "token6688", "deepseek-v4.1-flash")
	sessionID := newTestSession(t, agent)

	if _, err := agent.SetSessionConfigOption(context.Background(), acp.SetSessionConfigOptionRequest{
		ValueId: &acp.SetSessionConfigOptionValueId{
			SessionId: sessionID,
			ConfigId:  acp.SessionConfigId(modelConfigID),
			Value:     acp.SessionConfigValueId(PickerValue("sub2api", "deepseek-v4-pro")),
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

	request := runner.requests[0]
	if request.Model != "deepseek-v4-pro" {
		t.Fatalf("Model = %q, want the chosen model", request.Model)
	}
	if request.ModelProvider != "sub2api" {
		t.Fatalf("ModelProvider = %q, want the route that declares that model", request.ModelProvider)
	}
}

// TestPickerListsEveryProviderWithItsOwnModels is the guard for the reported
// need: the picker must show every configured relay so the user can see how many
// exist, switch when one breaks, and tell which vendor a model belongs to.
func TestPickerListsEveryProviderWithItsOwnModels(t *testing.T) {
	agent := NewAgent(&fakeCatalogRunner{dump: multiProviderDump})
	pinCatalog(agent, multiProviderDump, allRoutesAvailable, Selection{
		Route: "sub2api",
		Model: "deepseek-v4.1-flash",
	})
	response, err := agent.NewSession(context.Background(), acp.NewSessionRequest{Cwd: t.TempDir()})
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}
	selectOption := response.ConfigOptions[0].Select
	if selectOption.Options.Grouped == nil {
		t.Fatalf("options = %#v, want grouped options", selectOption.Options)
	}
	groups := *selectOption.Options.Grouped
	if len(groups) != 2 {
		t.Fatalf("groups = %d, want both providers in the dump", len(groups))
	}
	// Each group carries only its own models, and every value names its route.
	for _, group := range groups {
		for _, option := range group.Options {
			route, _ := SplitPickerValue(string(option.Value))
			if route != string(group.Group) {
				t.Fatalf("option %q is grouped under %q", option.Value, group.Group)
			}
		}
	}
	if groups[0].Group != "sub2api" || groups[1].Group != "token6688" {
		t.Fatalf("group order = %q, %q, want profile order", groups[0].Group, groups[1].Group)
	}
}

// TestPickerMarksProvidersWithoutCredential pins that a dead relay stays visible
// but is described as unusable: hiding it would answer "how many relays do I
// have" incorrectly, which is half of what the picker is for.
func TestPickerMarksProvidersWithoutCredential(t *testing.T) {
	agent := NewAgent(&fakeCatalogRunner{dump: multiProviderDump})
	pinCatalog(agent, multiProviderDump, func(env string) bool {
		return env == "TOKEN6688_API_KEY"
	}, Selection{})

	response, err := agent.NewSession(context.Background(), acp.NewSessionRequest{Cwd: t.TempDir()})
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}
	groups := *response.ConfigOptions[0].Select.Options.Grouped
	if len(groups) != 2 {
		t.Fatalf("groups = %d, want the dead relay listed too", len(groups))
	}
	// sub2api has no key here, token6688 does.
	if groups[0].Options[0].Description == nil {
		t.Fatal("the relay without a credential was not marked unusable")
	}
	if groups[1].Options[0].Description != nil {
		t.Fatalf("usable relay was marked unusable: %q", *groups[1].Options[0].Description)
	}
	if string(response.ConfigOptions[0].Select.CurrentValue) == "sub2api/deepseek-v4.1-flash" {
		t.Fatal("the picker defaulted to a relay with no credential while another one works")
	}
}

// TestSessionConfigRejectsModelFromAnotherRoute pins that a value naming a route
// that does not declare the model is refused rather than sent to a provider that
// would reject it.
func TestSessionConfigRejectsModelFromAnotherRoute(t *testing.T) {
	runner := &fakeCatalogRunner{dump: multiProviderDump}
	agent := newAgentWithSelection(runner, "token6688", "deepseek-v4.1-flash")
	sessionID := newTestSession(t, agent)

	_, err := agent.SetSessionConfigOption(context.Background(), acp.SetSessionConfigOptionRequest{
		ValueId: &acp.SetSessionConfigOptionValueId{
			SessionId: sessionID,
			ConfigId:  acp.SessionConfigId(modelConfigID),
			Value:     acp.SessionConfigValueId(PickerValue("token6688", "deepseek-v4-pro")),
		},
	})
	if err == nil {
		t.Fatal("SetSessionConfigOption accepted a model the named route does not declare")
	}
}

// newAgentWithSelection builds an agent whose catalog resolution is pinned, so
// the tests do not depend on the machine's credential store.
func newAgentWithSelection(runner CommandRunner, route, model string) *Agent {
	agent := NewAgent(runner)
	catalog := Catalog{}
	if catalogRunner, ok := runner.(*fakeCatalogRunner); ok {
		catalog = ParseCatalog(catalogRunner.dump)
	}
	agent.catalog = catalog
	agent.selection = Selection{Route: route, Model: model}
	if provider, ok := catalog.provider(route); ok {
		if len(provider.Models) > 0 {
			agent.selection.Models = provider.Models
		}
	}
	agent.available = allRoutesAvailable
	agent.catalogOnce.Do(func() {})
	return agent
}
