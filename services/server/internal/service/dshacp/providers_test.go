package dshacp

import "testing"

// multiProviderDump mirrors the composed `--dump-config` shape: `providers:` is
// nested under the llm-pi-ai entry, each route owns its own `models:` list, and
// the routes declare different model ids. Captured from a real profile that keeps
// a dead relay next to a working one.
const multiProviderDump = `- id: agent-default-model
  name: '@deepseek-ai/dsh-agent-default-model'
  config:
    provider: sub2api
    model: deepseek-v4.1-flash
# == @deepseek-ai/dsh-base
- id: llm-pi-ai
  name: '@deepseek-ai/dsh-llm-pi-ai'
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
      token6688:
        displayName: token6688
        apiKeyEnv: TOKEN6688_API_KEY
        api: openai-completions
        baseURL: https://yf.token6688.com/v1
        models:
          - id: deepseek-v4.1-flash
            name: deepseek-v4.1-flash
          - id: deepseek-v4-pro-0813
            name: deepseek-v4-pro-0813
- id: llm-deepseek
  name: '@deepseek-ai/dsh-llm-deepseek-api-key'
- id: web-search-deepseek
  config:
    apiKeyEnv: DEEPSEEK_API_KEY
`

func TestParseProvidersReadsRoutesAndTheirOwnModels(t *testing.T) {
	providers := ParseProviders(multiProviderDump)

	if len(providers) != 2 {
		t.Fatalf("providers = %#v, want the two declared routes", providers)
	}
	if providers[0].Route != "sub2api" || providers[1].Route != "token6688" {
		t.Fatalf("routes = %q, %q, want sub2api then token6688 in profile order", providers[0].Route, providers[1].Route)
	}
	if providers[0].APIKeyEnv != "SUB2API_API_KEY" {
		t.Fatalf("sub2api apiKeyEnv = %q", providers[0].APIKeyEnv)
	}
	if providers[1].DisplayName != "token6688" {
		t.Fatalf("token6688 displayName = %q", providers[1].DisplayName)
	}
	// Model ids are route-specific: the two routes must not share one list.
	if got := modelIDs(providers[0].Models); len(got) != 3 || got[0] != "deepseek-v4-flash" || got[2] != "deepseek-v4.1-flash" {
		t.Fatalf("sub2api models = %v", got)
	}
	if got := modelIDs(providers[1].Models); len(got) != 2 || got[0] != "deepseek-v4.1-flash" || got[1] != "deepseek-v4-pro-0813" {
		t.Fatalf("token6688 models = %v", got)
	}
	// apiKeyEnv belongs to a route, not to every entry in the file.
	for _, provider := range providers {
		if provider.APIKeyEnv == "DEEPSEEK_API_KEY" {
			t.Fatalf("route %q picked up an apiKeyEnv from outside the providers map", provider.Route)
		}
	}
}

func TestParseProvidersStopsAtProvidersBlockBoundary(t *testing.T) {
	// The trailing entry declares its own apiKeyEnv one level shallower than a
	// route key; sliding past the block would invent a route out of it.
	dump := `- id: llm-pi-ai
  config:
    providers:
      only:
        apiKeyEnv: ONLY_KEY
- id: web-search-deepseek
  config:
    apiKeyEnv: DEEPSEEK_API_KEY
`
	providers := ParseProviders(dump)
	if len(providers) != 1 || providers[0].Route != "only" {
		t.Fatalf("providers = %#v, want only the one route", providers)
	}
}

func TestParseProvidersWithoutProvidersMap(t *testing.T) {
	if providers := ParseProviders("- id: jobs\n  config: {}\n"); len(providers) != 0 {
		t.Fatalf("providers = %#v, want none", providers)
	}
}

func TestSelectProviderPrefersDefaultWhenItWorks(t *testing.T) {
	catalog := ParseCatalog(multiProviderDump)

	selection, usable := SelectProvider(catalog, allKeysAvailable)

	if !usable {
		t.Fatal("usable = false, want the profile default to be used")
	}
	if selection.Route != "sub2api" {
		t.Fatalf("route = %q, want the profile default sub2api", selection.Route)
	}
	if selection.Model != "deepseek-v4.1-flash" {
		t.Fatalf("model = %q, want the profile default model", selection.Model)
	}
}

// TestSelectProviderFallsBackToWorkingRoute is the regression guard for the
// failure this whole change exists for: the profile default's relay key is gone
// from the credential store, DSH itself refuses to fail over, and the backend
// used to report a dead credential while a perfectly good route sat right next
// to it.
func TestSelectProviderFallsBackToWorkingRoute(t *testing.T) {
	catalog := ParseCatalog(multiProviderDump)
	available := func(name string) bool { return name == "TOKEN6688_API_KEY" }

	selection, usable := SelectProvider(catalog, available)

	if !usable {
		t.Fatal("usable = false, want the surviving route to be selected")
	}
	if selection.Route != "token6688" {
		t.Fatalf("route = %q, want token6688", selection.Route)
	}
	// The fallback route's own first model, never the dead route's model id:
	// providers reject model ids they do not declare.
	if selection.Model != "deepseek-v4.1-flash" {
		t.Fatalf("model = %q, want token6688's first model", selection.Model)
	}
	if got := modelIDs(selection.Models); len(got) != 2 || got[1] != "deepseek-v4-pro-0813" {
		t.Fatalf("models = %v, want token6688's own list", got)
	}
}

func TestSelectProviderReportsWhenNoRouteWorks(t *testing.T) {
	catalog := ParseCatalog(multiProviderDump)

	selection, usable := SelectProvider(catalog, func(string) bool { return false })

	if usable {
		t.Fatal("usable = true, want false when no route can authenticate")
	}
	// The selection is still best-effort so the picker can list the profile's
	// declared models instead of going blank.
	if selection.Route != "sub2api" || len(selection.Models) != 3 {
		t.Fatalf("selection = %#v, want the default route with its models", selection)
	}
}

func TestSelectProviderSkipsRoutesNeedingNoKeyOnlyAfterDefault(t *testing.T) {
	catalog := ParseCatalog(multiProviderDump)
	// nil means "cannot check"; the default must not be assumed usable then.
	selection, usable := SelectProvider(catalog, nil)
	if usable {
		t.Fatalf("usable = true with a nil availability check, selection = %#v", selection)
	}
}

func TestProviderForModelMapsModelToItsOwnRoute(t *testing.T) {
	catalog := ParseCatalog(multiProviderDump)

	provider, ok := catalog.providerForModel("deepseek-v4-pro-0813")
	if !ok {
		t.Fatal("providerForModel(deepseek-v4-pro-0813) = false, want the route declaring it")
	}
	if provider.Route != "token6688" {
		t.Fatalf("route = %q, want token6688", provider.Route)
	}

	if _, ok := catalog.providerForModel("gpt-9"); ok {
		t.Fatal("providerForModel(gpt-9) = true, want false for an undeclared model")
	}
	if _, ok := catalog.providerForModel("  "); ok {
		t.Fatal("providerForModel(empty) = true, want false")
	}
}

// TestChoicesListsEveryProviderWithItsOwnModels is the fixture-level guard for
// the picker: every configured relay appears, in profile order, each carrying
// only its own models. A picker built from the selected route alone could not
// answer "how many relays do I have", which is what the user asked for.
func TestChoicesListsEveryProviderWithItsOwnModels(t *testing.T) {
	choices := ParseCatalog(multiProviderDump).Choices(allKeysAvailable)

	if len(choices) != 2 {
		t.Fatalf("choices = %#v, want both declared routes", choices)
	}
	if choices[0].Route != "sub2api" || choices[1].Route != "token6688" {
		t.Fatalf("routes = %q, %q, want profile order", choices[0].Route, choices[1].Route)
	}
	// The model id deepseek-v4.1-flash is declared by both routes; each group
	// must still list only what its own route declares.
	if got := modelIDs(choices[0].Models); len(got) != 3 {
		t.Fatalf("sub2api models = %v, want its own three", got)
	}
	if got := modelIDs(choices[1].Models); len(got) != 2 || got[1] != "deepseek-v4-pro-0813" {
		t.Fatalf("token6688 models = %v, want its own two", got)
	}
	if choices[0].Label() != "Sub2API DeepSeek" || choices[1].Label() != "token6688" {
		t.Fatalf("labels = %q, %q, want displayName then the route name", choices[0].Label(), choices[1].Label())
	}
}

// TestChoicesMarksUnusableProvidersKeepsThemVisible pins the "show but disable"
// rule: a relay whose credential is missing must still be listed, so the gap is
// visible instead of silently shrinking the list.
func TestChoicesMarksUnusableProvidersKeepsThemVisible(t *testing.T) {
	onlyToken := func(env string) bool { return env == "TOKEN6688_API_KEY" }
	choices := ParseCatalog(multiProviderDump).Choices(onlyToken)

	if len(choices) != 2 {
		t.Fatalf("choices = %#v, want the unusable relay listed too", choices)
	}
	if choices[0].Available {
		t.Fatal("sub2api reported available although its key does not resolve")
	}
	if !choices[1].Available {
		t.Fatal("token6688 reported unavailable although its key resolves")
	}
}

func TestPickerValueRoundTripsRouteAndModel(t *testing.T) {
	if got := PickerValue("token6688", "deepseek-v4.1-flash"); got != "token6688/deepseek-v4.1-flash" {
		t.Fatalf("PickerValue = %q", got)
	}
	route, model := SplitPickerValue("token6688/deepseek-v4.1-flash")
	if route != "token6688" || model != "deepseek-v4.1-flash" {
		t.Fatalf("SplitPickerValue = %q, %q", route, model)
	}
	// A bare model id has no route, which callers must resolve themselves.
	if route, model := SplitPickerValue("deepseek-v4-pro"); route != "" || model != "deepseek-v4-pro" {
		t.Fatalf("bare value = %q, %q, want no route", route, model)
	}
	// No route means no provider: never invent one from an empty prefix.
	if got := PickerValue("", "deepseek-v4-pro"); got != "deepseek-v4-pro" {
		t.Fatalf("PickerValue without a route = %q", got)
	}
}

// TestChoiceForPickerValueKeepsTheNamedRoute guards against resolving a model id
// to the wrong relay: the same id exists under both routes here, so only the
// prefix can say which one the user actually picked.
func TestChoiceForPickerValueKeepsTheNamedRoute(t *testing.T) {
	catalog := ParseCatalog(multiProviderDump)

	for _, route := range []string{"sub2api", "token6688"} {
		choice, model, ok := catalog.ChoiceForPickerValue(PickerValue(route, "deepseek-v4.1-flash"), allKeysAvailable)
		if !ok {
			t.Fatalf("%s/deepseek-v4.1-flash did not resolve", route)
		}
		if choice.Route != route || model != "deepseek-v4.1-flash" {
			t.Fatalf("resolved to %q/%q, want %q", choice.Route, model, route)
		}
		if !choice.Available {
			t.Fatalf("%s reported unavailable although every key resolves", route)
		}
	}

	// A route that does not declare the model must not resolve it.
	if _, _, ok := catalog.ChoiceForPickerValue(PickerValue("token6688", "deepseek-v4-flash"), allKeysAvailable); ok {
		t.Fatal("resolved a model on a route that does not declare it")
	}
	if _, _, ok := catalog.ChoiceForPickerValue(PickerValue("nope", "deepseek-v4-pro"), allKeysAvailable); ok {
		t.Fatal("resolved a model on an undeclared route")
	}
}

func allKeysAvailable(string) bool { return true }

func modelIDs(models []Model) []string {
	ids := make([]string, 0, len(models))
	for _, model := range models {
		ids = append(ids, model.ID)
	}
	return ids
}
