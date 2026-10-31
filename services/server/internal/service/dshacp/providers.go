package dshacp

import "strings"

// providerMapKey is the profile key that holds the model routes declared by the
// llm-pi-ai plugin. Every route under it is one selectable provider.
const providerMapKey = "providers:"

// effortsKey is the per-model block that lists accepted reasoning levels.
const effortsKey = "reasoningEfforts:"

// Provider is one model route the DSH profile declares.
//
// DSH resolves a turn by route name: agent-default-model.provider names the
// route, and that route's apiKeyEnv names the secret it authenticates with. A
// profile can declare several routes, but DSH itself never fails over between
// them — a route whose secret is missing fails the whole turn with
// MISSING_CREDENTIAL. The adapter therefore picks the route up front, which is
// the only place that knows about the alternatives.
type Provider struct {
	// Route is the map key DSH resolves, e.g. "token6688".
	Route string
	// DisplayName is the human label from the profile, if it declares one.
	DisplayName string
	// APIKeyEnv is the environment variable this route authenticates with.
	// Empty means the route needs no key (local adapters, spawn routes).
	APIKeyEnv string
	// Models are the model ids this route declares, in profile order. Model
	// ids are route-specific: the same profile can list deepseek-v4.1-flash
	// under one route and reject it under another.
	Models []Model
}

// Catalog is everything the adapter reads from `dsh --profile X --dump-config`
// about model routing. It is the single source of truth for both the model
// picker and the self-check.
type Catalog struct {
	Providers       []Provider
	DefaultProvider string
	DefaultModel    string
	// DefaultReasoning is the profile's own reasoning level for the default
	// turn, so the level picker can show what is actually running.
	DefaultReasoning string
	// Models is the flat list across every `models:` block. It is only a
	// fallback for profiles that declare models without a `providers:` map.
	Models []Model
}

// ParseCatalog reads the provider routes and the profile defaults in one pass.
func ParseCatalog(config string) Catalog {
	models, defaults := ParseModels(config)
	return Catalog{
		DefaultProvider:  defaults.Provider,
		DefaultModel:     defaults.Model,
		DefaultReasoning: defaults.Reasoning,
		Models:           models,
		Providers:        ParseProviders(config),
	}
}

// ParseProviders collects the routes declared under `providers:`.
//
// Only `apiKeyEnv`, `displayName` and the route's own `models:` block are read:
// baseURL and api never affect which route can run, so parsing them would only
// add ways to be wrong.
func ParseProviders(config string) []Provider {
	providers := make([]Provider, 0, 4)
	var current *Provider

	providersIndent := -1
	routeIndent := -1
	modelsIndent := -1
	// effortsIndent tracks a model's `reasoningEfforts:` block so its levels
	// land on the model that declares them.
	effortsIndent := -1

	flush := func() {
		if current == nil {
			return
		}
		providers = append(providers, *current)
		current = nil
	}

	for _, raw := range strings.Split(config, "\n") {
		line := strings.TrimRight(raw, "\r")
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		indent := len(line) - len(strings.TrimLeft(line, " "))

		// Leaving the providers block ends the last route.
		if providersIndent >= 0 && indent <= providersIndent {
			flush()
			providersIndent, routeIndent, modelsIndent, effortsIndent = -1, -1, -1, -1
		}
		if trimmed == providerMapKey {
			flush()
			providersIndent, routeIndent, modelsIndent, effortsIndent = indent, -1, -1, -1
			continue
		}
		if providersIndent < 0 {
			continue
		}
		if effortsIndent >= 0 {
			if indent > effortsIndent && current != nil && len(current.Models) > 0 {
				if level, ok := effortListItem(trimmed); ok {
					last := &current.Models[len(current.Models)-1]
					last.Efforts = append(last.Efforts, level)
				}
				continue
			}
			effortsIndent = -1
		}
		if modelsIndent >= 0 {
			if indent > modelsIndent {
				if trimmed == effortsKey {
					effortsIndent = indent
					continue
				}
				if id, ok := modelListItem(trimmed); ok && current != nil {
					current.Models = append(current.Models, Model{ID: id, Name: id})
				}
				continue
			}
			modelsIndent = -1
		}
		if routeIndent < 0 {
			routeIndent = indent
		}
		if indent <= routeIndent {
			// A route is the only mapping key at this level.
			if indent == routeIndent && strings.HasSuffix(trimmed, ":") {
				flush()
				current = &Provider{Route: stringValue(strings.TrimSuffix(trimmed, ":"))}
			}
			continue
		}
		if current == nil {
			continue
		}
		switch {
		case strings.HasPrefix(trimmed, "displayName:"):
			current.DisplayName = stringValue(strings.TrimPrefix(trimmed, "displayName:"))
		case strings.HasPrefix(trimmed, "apiKeyEnv:"):
			current.APIKeyEnv = stringValue(strings.TrimPrefix(trimmed, "apiKeyEnv:"))
		case trimmed == "models:":
			modelsIndent = indent
		}
	}
	flush()
	return providers
}

// modelListItem reports the model id declared by one `- id: <model>` line.
func modelListItem(trimmed string) (string, bool) {
	const prefix = "- id:"
	if !strings.HasPrefix(trimmed, prefix) {
		return "", false
	}
	id := stringValue(strings.TrimPrefix(trimmed, prefix))
	return id, id != ""
}

// effortListItem reads one reasoning level from a `reasoningEfforts:` block.
// The key names the level and the value is what DSH forwards upstream; `off:
// null` is a real level, so the key is what counts.
func effortListItem(trimmed string) (string, bool) {
	key, _, ok := strings.Cut(trimmed, ":")
	if !ok {
		return "", false
	}
	key = stringValue(key)
	return key, key != ""
}

// stringValue normalises one YAML scalar the profile dump may have quoted.
func stringValue(value string) string {
	return unquoteYAML(strings.TrimSpace(value))
}

// ProviderAvailability reports whether a route's credential can be resolved.
// Nil apiKeyEnv names are always available and are not passed in.
type ProviderAvailability func(apiKeyEnv string) bool

// Selection is the route a single turn should use.
type Selection struct {
	Route  string
	Model  string
	Models []Model
}

// SelectProvider picks the route a turn should use.
//
// The profile default wins whenever its credential resolves, so nothing changes
// for a working setup. When it does not, the first route that does resolve is
// used instead: DSH will not fail over on its own, and failing here would mean
// a single dead relay key takes the whole backend down.
//
// The boolean reports whether a usable route was found. It can be false while
// returning a best-effort selection, so callers can still list the profile's
// declared models; the self-check is what surfaces the missing credential.
func SelectProvider(catalog Catalog, available ProviderAvailability) (Selection, bool) {
	if provider, ok := catalog.provider(catalog.DefaultProvider); ok && providerUsable(provider, available) {
		return selectionFor(catalog, provider, catalog.DefaultModel), true
	}
	for _, provider := range catalog.Providers {
		if !providerUsable(provider, available) {
			continue
		}
		return selectionFor(catalog, provider, ""), true
	}
	if provider, ok := catalog.provider(catalog.DefaultProvider); ok {
		return selectionFor(catalog, provider, catalog.DefaultModel), false
	}
	return Selection{
		Route:  catalog.DefaultProvider,
		Model:  stringValue(catalog.DefaultModel),
		Models: catalog.Models,
	}, false
}

// providerUsable reports whether one route can authenticate.
func providerUsable(provider Provider, available ProviderAvailability) bool {
	env := strings.TrimSpace(provider.APIKeyEnv)
	if env == "" {
		return true
	}
	if available == nil {
		return false
	}
	return available(env)
}

// provider looks up one route by name.
func (catalog Catalog) provider(route string) (Provider, bool) {
	route = strings.TrimSpace(route)
	if route == "" {
		return Provider{}, false
	}
	for _, provider := range catalog.Providers {
		if provider.Route == route {
			return provider, true
		}
	}
	return Provider{}, false
}

// providerForModel finds the route that declares a model id, preferring the
// profile default. Model ids are route-specific, so a chosen model has to carry
// its route into the run or DSH rejects it.
func (catalog Catalog) providerForModel(model string) (Provider, bool) {
	model = strings.TrimSpace(model)
	if model == "" {
		return Provider{}, false
	}
	if provider, ok := catalog.provider(catalog.DefaultProvider); ok && containsModel(provider.Models, model) {
		return provider, true
	}
	for _, provider := range catalog.Providers {
		if containsModel(provider.Models, model) {
			return provider, true
		}
	}
	return Provider{}, false
}

// selectionFor builds the turn's route/model pair from one provider.
func selectionFor(catalog Catalog, provider Provider, preferred string) Selection {
	models := provider.Models
	if len(models) == 0 {
		models = catalog.Models
	}
	model := strings.TrimSpace(preferred)
	switch {
	case model != "" && (len(models) == 0 || containsModel(models, model)):
		// The preferred model is declared by this route, or the route
		// declares no list at all and anything is up to DSH.
	case len(models) > 0:
		model = models[0].ID
	default:
		model = ""
	}
	return Selection{
		Route:  provider.Route,
		Model:  model,
		Models: models,
	}
}

// providerSeparator joins a route and a model id into one picker value.
//
// The value has to carry both because a model id alone is ambiguous: the same
// id can be declared by several routes, and DSH rejects it on a route that does
// not declare it. `route/model` is not an invention of this adapter — the
// workspace picker already splits its option values on the first slash to build
// its provider column, so this is the shape it expects.
const providerSeparator = "/"

// ProviderChoice is one selectable provider in the model picker.
type ProviderChoice struct {
	// Route is the DSH route name, e.g. "token6688".
	Route string
	// Name is the label shown as the provider column header.
	Name string
	// Available reports whether this route's credential resolves. Unavailable
	// routes are still listed so the user can see which relays exist and which
	// one broke, but they must not be selectable.
	Available bool
	// Models are this route's own models, in profile order.
	Models []Model
}

// Label is the provider column label, falling back to the route name.
func (choice ProviderChoice) Label() string {
	if strings.TrimSpace(choice.Name) != "" {
		return choice.Name
	}
	return choice.Route
}

// PickerValue encodes one model as the picker value that carries its route.
func PickerValue(route, model string) string {
	route = strings.TrimSpace(route)
	model = strings.TrimSpace(model)
	if route == "" {
		return model
	}
	return route + providerSeparator + model
}

// SplitPickerValue decodes a picker value back into route and model. A value
// without a route carries no provider, which means the caller has to resolve it.
func SplitPickerValue(value string) (string, string) {
	route, model, ok := strings.Cut(strings.TrimSpace(value), providerSeparator)
	if !ok {
		return "", strings.TrimSpace(value)
	}
	route = strings.TrimSpace(route)
	model = strings.TrimSpace(model)
	if route == "" || model == "" {
		return "", strings.TrimSpace(value)
	}
	return route, model
}

// Choices lists every provider the profile declares, in profile order, each with
// its own models and whether it can authenticate right now.
//
// Every provider is included even when it cannot be used: the picker is how the
// user finds out how many relays are configured and which one broke, which is
// exactly what a list filtered to the working route cannot tell them.
func (catalog Catalog) Choices(available ProviderAvailability) []ProviderChoice {
	choices := make([]ProviderChoice, 0, len(catalog.Providers))
	for _, provider := range catalog.Providers {
		models := provider.Models
		if len(models) == 0 {
			continue
		}
		choices = append(choices, ProviderChoice{
			Route:     provider.Route,
			Name:      provider.DisplayName,
			Available: providerUsable(provider, available),
			Models:    models,
		})
	}
	return choices
}

// ChoiceForPickerValue resolves one picker value into the provider it names.
//
// The route is taken from the value itself rather than guessed from the model
// id: the same model id can be declared by more than one route, so guessing
// would silently run the turn against a different relay than the user picked.
func (catalog Catalog) ChoiceForPickerValue(value string, available ProviderAvailability) (ProviderChoice, string, bool) {
	route, model := SplitPickerValue(value)
	if model == "" {
		return ProviderChoice{}, "", false
	}
	provider, ok := Provider{}, false
	switch {
	case route != "":
		provider, ok = catalog.provider(route)
		if ok && !providerDeclares(provider, catalog, model) {
			return ProviderChoice{}, "", false
		}
	default:
		provider, ok = catalog.providerForModel(model)
	}
	if !ok {
		return ProviderChoice{}, "", false
	}
	return ProviderChoice{
		Route:     provider.Route,
		Name:      provider.DisplayName,
		Available: providerUsable(provider, available),
		Models:    provider.Models,
	}, model, true
}

// providerDeclares reports whether a route declares a model id.
func providerDeclares(provider Provider, catalog Catalog, model string) bool {
	if len(provider.Models) == 0 {
		// A route with no model list defers to DSH, so any id is allowed.
		return true
	}
	return containsModel(provider.Models, model)
}
