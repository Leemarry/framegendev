package settings

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	"gopkg.in/yaml.v3"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/custom"
)

// 这套同步把 DSH 应用「Models」页配置的中转搬进应用的供应商列表。
//
// 背景：应用和 DSH 各自保存一份供应商。用户在 DSH 里换掉失效中转之后，应用的
// 选择器仍然只认自己那份，于是要么看到死掉的旧中转，要么根本选不到新配的。
// 这里以 DSH 桌面端 profile 为唯一来源物化出「托管供应商」：
//
//   - 只增删改 definition.source=dsh 的托管行；用户自己建的其他供应商不碰；
//   - 同一条中转在应用里已经有一份手工建的（baseURL 相同、模型都被这条 route 覆盖）时，
//     优先「认领」那一行，并把同步早先建的 dsh- 重复行删掉——DSH 删 route 时删的
//     就是用户在设置页看到的那一行，不会留下幽灵；
//   - 托管行沿用用户的启停状态，避免同步把用户手动停用的又打开。
//
// 元数据（displayName、baseURL、模型、凭据名）都只从 profile 与凭据库读取，
// 不在此处维护第二份清单。
const (
	dshDesktopProfileRelPath = "profiles/desktop/cordis.patch.yml"
	dshCredentialsFileName   = ".credentials.yaml"
	dshProviderEntryID       = "llm-pi-ai"
	dshProviderIDPrefix      = "dsh-"
	dshDefinitionSourceField = "source"
	dshDefinitionSourceValue = "dsh"
	// dshDefinitionRouteField 记住这条托管行对应 DSH 里的哪个 route。
	// 认领来的行保留原 ID（模型路由不变），靠这个字段而不是 ID 前缀认领/删除。
	dshDefinitionRouteField = "dshRoute"
)

// ErrDSHConfigNotFound means the DSH desktop profile is absent on this machine.
var ErrDSHConfigNotFound = errors.New("没有找到 DSH 应用的供应商配置")

// DSHProviderModel is one model declared by a DSH provider.
type DSHProviderModel struct {
	ID            string
	Name          string
	Input         []string
	ContextWindow int
	MaxTokens     int
}

// DSHProviderRoute is one OpenAI-compatible route declared by the DSH app.
type DSHProviderRoute struct {
	Route       string
	DisplayName string
	BaseURL     string
	APIKeyEnv   string
	Models      []DSHProviderModel
}

// DSHProviderSync reports what one reconciliation changed. Available is false
// when the machine has no DSH profile, so the UI can stay silent. Adopted lists
// local providers that were taken over instead of creating a dsh- duplicate.
type DSHProviderSync struct {
	Available bool     `json:"available"`
	Added     []string `json:"added"`
	Adopted   []string `json:"adopted"`
	Updated   []string `json:"updated"`
	Removed   []string `json:"removed"`
	Skipped   []string `json:"skipped"`
}

// SetDSHHomeDir overrides where the DSH profile is read from. Tests use it;
// production resolves ~/.dsh lazily.
func (service *Settings) SetDSHHomeDir(dir string) {
	service.dshHomeDir = dir
}

func (service *Settings) dshHome() (string, error) {
	if trimmed := strings.TrimSpace(service.dshHomeDir); trimmed != "" {
		return trimmed, nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("locating DSH home: %w", err)
	}
	return filepath.Join(home, ".dsh"), nil
}

// ReadDSHProviderRoutes parses providers from the DSH desktop profile. The
// document is walked as a YAML node tree so unknown tags such as !!js survive
// without being evaluated.
func ReadDSHProviderRoutes(dshHome string) ([]DSHProviderRoute, error) {
	path := filepath.Join(dshHome, filepath.FromSlash(dshDesktopProfileRelPath))
	raw, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, ErrDSHConfigNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("reading DSH providers: %w", err)
	}
	doc, err := parseYAMLNode(raw)
	if err != nil {
		return nil, fmt.Errorf("parsing %s: %w", path, err)
	}
	entries := yamlRootSequence(doc)
	var entry *yaml.Node
	for _, candidate := range entries {
		if yamlScalar(yamlMappingValue(candidate, "id")) == dshProviderEntryID {
			entry = candidate
			break
		}
	}
	if entry == nil {
		return nil, nil
	}
	providers := yamlMappingValue(yamlMappingValue(entry, "config"), "providers")
	if providers == nil || providers.Kind != yaml.MappingNode {
		return nil, nil
	}
	routes := make([]DSHProviderRoute, 0, len(providers.Content)/2)
	for index := 0; index+1 < len(providers.Content); index += 2 {
		route := strings.TrimSpace(providers.Content[index].Value)
		value := providers.Content[index+1]
		if route == "" || value.Kind != yaml.MappingNode {
			continue
		}
		item := DSHProviderRoute{
			Route:       route,
			DisplayName: yamlScalar(yamlMappingValue(value, "displayName")),
			BaseURL:     yamlScalar(yamlMappingValue(value, "baseURL")),
			APIKeyEnv:   yamlScalar(yamlMappingValue(value, "apiKeyEnv")),
		}
		models := yamlMappingValue(value, "models")
		if models != nil && models.Kind == yaml.SequenceNode {
			for _, modelNode := range models.Content {
				id := yamlScalar(yamlMappingValue(modelNode, "id"))
				if id == "" {
					continue
				}
				model := DSHProviderModel{
					ID:            id,
					Name:          yamlScalar(yamlMappingValue(modelNode, "name")),
					ContextWindow: yamlInt(yamlMappingValue(modelNode, "contextWindow")),
					MaxTokens:     yamlInt(yamlMappingValue(modelNode, "maxTokens")),
				}
				if input := yamlMappingValue(modelNode, "input"); input != nil && input.Kind == yaml.SequenceNode {
					for _, kind := range input.Content {
						if value := yamlScalar(kind); value != "" {
							model.Input = append(model.Input, value)
						}
					}
				}
				item.Models = append(item.Models, model)
			}
		}
		routes = append(routes, item)
	}
	return routes, nil
}

// ReadDSHCredentials returns the DSH credential-store refs. Only plain string
// values are taken: object-shaped entries belong to other credential kinds.
func ReadDSHCredentials(dshHome string) (map[string]string, error) {
	path := filepath.Join(dshHome, dshCredentialsFileName)
	raw, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return map[string]string{}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("reading DSH credentials: %w", err)
	}
	doc, err := parseYAMLNode(raw)
	if err != nil {
		return nil, fmt.Errorf("parsing %s: %w", path, err)
	}
	refs := yamlMappingValue(yamlRootMapping(doc), "refs")
	values := map[string]string{}
	if refs == nil || refs.Kind != yaml.MappingNode {
		return values, nil
	}
	for index := 0; index+1 < len(refs.Content); index += 2 {
		name := strings.TrimSpace(refs.Content[index].Value)
		secret := yamlScalar(refs.Content[index+1])
		if name != "" && secret != "" {
			values[name] = secret
		}
	}
	return values, nil
}

// SyncDSHProviders reconciles the application's custom providers with the DSH
// app configuration. Providers it did not create are never modified.
func (service *Settings) SyncDSHProviders(ctx context.Context) (DSHProviderSync, error) {
	return service.syncDSHProviders(ctx, true)
}

// syncDSHProvidersIfChanged reconciles only when the DSH profile or credential
// file changed since the last run, so read paths can follow local edits without
// stat-ing or parsing anything on every request.
func (service *Settings) syncDSHProvidersIfChanged(ctx context.Context) {
	if !service.dshSyncEnabled || service.dshSyncing.Load() {
		return
	}
	_, _ = service.syncDSHProviders(ctx, false)
}

// EnableDSHProviderSync turns on the implicit reconcile that runs before custom
// providers are listed. Off by default so tests and headless runs never read the
// developer's own ~/.dsh.
func (service *Settings) EnableDSHProviderSync() {
	service.dshSyncEnabled = true
}

func (service *Settings) syncDSHProviders(ctx context.Context, force bool) (DSHProviderSync, error) {
	result := DSHProviderSync{Added: []string{}, Adopted: []string{}, Updated: []string{}, Removed: []string{}, Skipped: []string{}}
	home, err := service.dshHome()
	if err != nil {
		return result, err
	}
	signature, err := dshHomeSignature(home)
	if err != nil {
		return result, err
	}
	service.dshSyncMu.Lock()
	defer service.dshSyncMu.Unlock()
	if !force && signature == service.dshSignature {
		return result, nil
	}
	service.dshSyncing.Store(true)
	defer service.dshSyncing.Store(false)
	routes, err := ReadDSHProviderRoutes(home)
	if errors.Is(err, ErrDSHConfigNotFound) {
		// 记住「没有配置」这个状态，避免每个请求都去 stat 一遍。
		service.dshSignature = signature
		return result, nil
	}
	if err != nil {
		return result, err
	}
	credentials, err := ReadDSHCredentials(home)
	if err != nil {
		return result, err
	}
	result.Available = true

	current, err := service.ListCustomProviders(ctx)
	if err != nil {
		return result, err
	}

	desired := make(map[string]struct{}, len(routes))
	// assigned 记录这一轮已经归给某条 route 的行，避免两条 route 抢同一行。
	assigned := make(map[string]struct{}, len(routes))
	for _, route := range routes {
		// 只要 DSH profile 里还写着这条 route，它就算「仍然存在」——即使这一刻
		// 凭据库缺 key、定义不完整。否则用户在 DSH 里临时换个 key，应用就会把
		// 这条托管行（连同密钥）当成被删掉的 route 删掉。
		desired[route.Route] = struct{}{}
		definition, reason := dshDefinition(route, credentials)
		if reason != "" {
			result.Skipped = append(result.Skipped, reason)
			continue
		}
		key := strings.TrimSpace(credentials[route.APIKeyEnv])
		previous, found := dshManagedProviderForRoute(current, route.Route, assigned)
		// 应用里可能已经有一条手工建的同地址供应商（同步功能之前建的，或者
		// 建完又手填了同一个中转）。认领它，而不是再建一条 dsh- 重复行：
		// 一条中转只留一行，DSH 删掉 route 时删的就是用户在设置页看到的那一行，
		// 不会留下「DSH 里已经没有、应用里还在」的幽灵条目。
		// 认领保留原 ID，模型路由不变，已记住的选择不会失效。
		// 已经有同步建的 dsh- 行时也认领：否则用户手建的那一行永远不跟 DSH 走，
		// 删了 route 它还留着，就是同一个幽灵的另一种走法。
		// 只在「现有的托管行就是同步按 route 建的 dsh- 行」时才这样改认领，
		// 认领来的行 ID 不是 dsh-，下一轮不会再被别的行抢走，不会来回翻。
		candidate, adoptable := dshAdoptableProvider(current, route, assigned)
		if adoptable && found {
			switch {
			case previous.Definition.ID != dshProviderID(route.Route):
				// 这条 route 已经认领过另一行了。再换认领对象只会让两行每轮互换，
				// 而多出来的那一行是用户自己建的，静默删掉等于替他做决定。
				adoptable = false
			case !modelsCoveredByRoute(previous.Definition, route):
				// 同步建的那行上用户自己加过模型。改认领会把它连模型一起删掉，
				// 宁可报出来让用户处理，也不静默丢配置。
				adoptable = false
				result.Skipped = append(result.Skipped, fmt.Sprintf("%s：%s 上有 DSH 没声明的模型，未改认领 %s", route.Route, previous.Definition.ID, candidate.Definition.ID))
			}
		}
		if adoptable {
			definition.ID = candidate.Definition.ID
			definition.Enabled = candidate.Definition.Enabled
			if _, err := service.SaveCustomProvider(ctx, definition.ID, CustomProviderMutation{Definition: definition, Revision: candidate.Revision, APIKey: &key}); err != nil {
				if errors.Is(err, custom.ErrInvalid) {
					result.Skipped = append(result.Skipped, fmt.Sprintf("%s：配置无效（%v）", route.Route, err))
					continue
				}
				return result, fmt.Errorf("adopting local provider %s for DSH route %s: %w", definition.ID, route.Route, err)
			}
			assigned[definition.ID] = struct{}{}
			result.Adopted = append(result.Adopted, definition.ID)
			if !found {
				continue
			}
			// 认领用户那一行之后，早先同步为同一条 route 建的 dsh- 行就是纯重复，
			// 留着会让选择器出现两条一模一样的渠道（密钥也重复一份）。
			if err := service.DeleteCustomProvider(ctx, previous.Definition.ID, previous.Revision); err != nil {
				if errors.Is(err, ErrCustomProviderInUse) {
					result.Skipped = append(result.Skipped, fmt.Sprintf("%s：仍有进行中的任务，暂未移除", previous.Definition.ID))
					continue
				}
				return result, fmt.Errorf("removing duplicated DSH provider %s: %w", previous.Definition.ID, err)
			}
			result.Removed = append(result.Removed, previous.Definition.ID)
			continue
		}
		if !found {
			// 托管 ID 已经被一行「这条 route 覆盖不了」的供应商占着：直接覆盖会
			// 抹掉它的视频/图片模型，所以宁可让这条 route 空着并说明原因。
			if occupant, taken := dshProviderByID(current, definition.ID); taken {
				result.Skipped = append(result.Skipped, fmt.Sprintf("%s：应用里已有同 ID 的供应商 %s，未覆盖", route.Route, occupant.Definition.ID))
				continue
			}
			if _, err := service.SaveCustomProvider(ctx, "", CustomProviderMutation{Definition: definition, APIKey: &key}); err != nil {
				if errors.Is(err, custom.ErrInvalid) {
					result.Skipped = append(result.Skipped, fmt.Sprintf("%s：配置无效（%v）", route.Route, err))
					continue
				}
				return result, fmt.Errorf("importing DSH provider %s: %w", route.Route, err)
			}
			assigned[definition.ID] = struct{}{}
			result.Added = append(result.Added, definition.ID)
			continue
		}
		assigned[previous.Definition.ID] = struct{}{}
		managed := isDSHManagedProvider(previous.Definition)
		definition.ID = previous.Definition.ID
		// 用户在托管行上自己加过的模型（DSH 那条 route 没声明的）继续留着：
		// 同步只覆盖 route 声明的部分，不静默删掉用户加的东西。
		definition.Models = mergeUndescribedModels(definition.Models, previous.Definition.Models)
		previousKey, _, err := service.apiKeys.Get(custom.KeyName(definition.ID))
		if err != nil {
			return result, err
		}
		if dshDefinitionEqual(previous.Definition, definition) && strings.TrimSpace(previousKey) == key {
			continue
		}
		if managed {
			// 用户手动停用的托管行，同步时保持停用。
			definition.Enabled = previous.Definition.Enabled
		}
		if _, err := service.SaveCustomProvider(ctx, definition.ID, CustomProviderMutation{Definition: definition, Revision: previous.Revision, APIKey: &key}); err != nil {
			if errors.Is(err, custom.ErrInvalid) {
				result.Skipped = append(result.Skipped, fmt.Sprintf("%s：配置无效（%v）", route.Route, err))
				continue
			}
			return result, fmt.Errorf("updating DSH provider %s: %w", route.Route, err)
		}
		result.Updated = append(result.Updated, definition.ID)
	}

	for _, provider := range current {
		if !isDSHManagedProvider(provider.Definition) {
			continue
		}
		route := dshManagedRoute(provider.Definition)
		if route == "" {
			for _, candidate := range routes {
				if dshProviderID(candidate.Route) == provider.Definition.ID {
					route = candidate.Route
					break
				}
			}
		}
		if _, keep := desired[route]; keep {
			continue
		}
		if err := service.DeleteCustomProvider(ctx, provider.Definition.ID, provider.Revision); err != nil {
			if errors.Is(err, ErrCustomProviderInUse) {
				result.Skipped = append(result.Skipped, fmt.Sprintf("%s：仍有进行中的任务，暂未移除", provider.Definition.ID))
				continue
			}
			return result, fmt.Errorf("removing stale DSH provider %s: %w", provider.Definition.ID, err)
		}
		result.Removed = append(result.Removed, provider.Definition.ID)
	}

	for _, list := range [][]string{result.Added, result.Adopted, result.Updated, result.Removed, result.Skipped} {
		sort.Strings(list)
	}
	service.dshSignature = signature
	return result, nil
}

// dshHomeSignature fingerprints the two files the sync depends on. mtime alone
// is not enough: a rewrite within the same clock tick still changes the size.
func dshHomeSignature(dshHome string) (string, error) {
	parts := make([]string, 0, 2)
	for _, rel := range []string{dshDesktopProfileRelPath, dshCredentialsFileName} {
		stat, err := os.Stat(filepath.Join(dshHome, filepath.FromSlash(rel)))
		switch {
		case errors.Is(err, os.ErrNotExist):
			parts = append(parts, "missing")
		case err != nil:
			return "", fmt.Errorf("stat DSH config %s: %w", rel, err)
		default:
			parts = append(parts, fmt.Sprintf("%d:%d", stat.ModTime().UnixNano(), stat.Size()))
		}
	}
	return strings.Join(parts, "|"), nil
}

func dshDefinition(route DSHProviderRoute, credentials map[string]string) (custom.Definition, string) {
	if strings.TrimSpace(route.BaseURL) == "" {
		return custom.Definition{}, fmt.Sprintf("%s：profile 里没有 baseURL", route.Route)
	}
	if len(route.Models) == 0 {
		return custom.Definition{}, fmt.Sprintf("%s：profile 里没有声明模型", route.Route)
	}
	env := strings.TrimSpace(route.APIKeyEnv)
	if env == "" {
		return custom.Definition{}, fmt.Sprintf("%s：profile 里没有 apiKeyEnv", route.Route)
	}
	if strings.TrimSpace(credentials[env]) == "" {
		return custom.Definition{}, fmt.Sprintf("%s：凭据库里没有 %s", route.Route, env)
	}
	models := make([]custom.Model, 0, len(route.Models))
	for _, entry := range route.Models {
		inputs := entry.Input
		if len(inputs) == 0 {
			inputs = []string{"text"}
		}
		name := strings.TrimSpace(entry.Name)
		if name == "" {
			name = entry.ID
		}
		models = append(models, custom.Model{
			ID:              entry.ID,
			Name:            name,
			Kind:            generation.KindText,
			Protocol:        custom.Chat,
			Capabilities:    &custom.Capabilities{Input: inputs, Output: []generation.Kind{generation.KindText}, Operations: []string{"generate"}},
			Streaming:       true,
			Tools:           true,
			Vision:          containsStringFold(inputs, "image"),
			ContextWindow:   entry.ContextWindow,
			MaxOutputTokens: entry.MaxTokens,
		})
	}
	displayName := strings.TrimSpace(route.DisplayName)
	if displayName == "" {
		displayName = route.Route
	}
	// 加前缀是因为应用里可能已经有同名的手动供应商（例如 lk888），
	// 两个都叫 lk888 时用户分不清哪个是 DSH 同步来的。认领来的行沿用
	// 原有的 ID（模型路由不变），靠 dshRoute 记住它来自哪条 route。
	return custom.Definition{
		SchemaVersion:  2,
		ID:             dshProviderID(route.Route),
		Name:           "DSH · " + displayName,
		BaseURL:        strings.TrimSpace(route.BaseURL),
		Enabled:        true,
		Models:         models,
		ProtocolGroups: custom.DefaultProtocolGroups(),
		Extra: map[string]json.RawMessage{
			dshDefinitionSourceField: json.RawMessage(strconv.Quote(dshDefinitionSourceValue)),
			dshDefinitionRouteField:  json.RawMessage(strconv.Quote(route.Route)),
		},
	}, ""
}

// dshProviderID keeps route names usable as provider IDs: DSH routes may
// contain dots or uppercase, while definition IDs only allow [a-z0-9_-].
func dshProviderID(route string) string {
	lowered := strings.ToLower(strings.TrimSpace(route))
	var builder strings.Builder
	lastDash := false
	for _, char := range lowered {
		word := char >= 'a' && char <= 'z' || char >= '0' && char <= '9' || char == '_'
		if word {
			builder.WriteRune(char)
			lastDash = false
			continue
		}
		// 其它字符（含 . 和 -）一律当一个分隔符，连续的只留一个。
		if !lastDash && builder.Len() > 0 {
			builder.WriteByte('-')
			lastDash = true
		}
	}
	slug := strings.Trim(builder.String(), "-")
	if slug == "" {
		slug = "route"
	}
	id := dshProviderIDPrefix + slug
	if len(id) > 64 {
		id = id[:64]
	}
	return id
}

// isDSHManagedProvider reports whether the sync owns this row. The marker is the
// source field, not the ID prefix: rows adopted from user-built providers keep
// their original ID but must still be updated and removed by the sync.
func isDSHManagedProvider(definition custom.Definition) bool {
	raw, ok := definition.Extra[dshDefinitionSourceField]
	if !ok {
		return false
	}
	var source string
	return json.Unmarshal(raw, &source) == nil && source == dshDefinitionSourceValue
}

// dshManagedRoute returns the DSH route a managed row was derived from, empty
// for rows written before the route field existed.
func dshManagedRoute(definition custom.Definition) string {
	raw, ok := definition.Extra[dshDefinitionRouteField]
	if !ok {
		return ""
	}
	var route string
	if json.Unmarshal(raw, &route) != nil {
		return ""
	}
	return strings.TrimSpace(route)
}

// dshManagedProviderForRoute finds the row the sync should update for a route.
// Adopted rows are matched by their recorded route; rows written before that
// field existed are matched by the managed ID they were given. Rows already
// claimed by another route in this run are skipped: a long route name is
// truncated when it becomes an ID, so two routes can share one ID.
func dshManagedProviderForRoute(providers []CustomProvider, route string, assigned map[string]struct{}) (CustomProvider, bool) {
	id := dshProviderID(route)
	for _, provider := range providers {
		if !isDSHManagedProvider(provider.Definition) {
			continue
		}
		if _, taken := assigned[provider.Definition.ID]; taken {
			continue
		}
		if dshManagedRoute(provider.Definition) == route || provider.Definition.ID == id {
			return provider, true
		}
	}
	return CustomProvider{}, false
}

// dshAdoptableProvider finds a local provider that already stands for the same
// relay, so the sync can take it over instead of adding a second row for it.
//
// Only rows the route can represent losslessly qualify: every declared model
// must be a text model the route also declares. Taking over anything else would
// drop models the user added (a relay often carries video or image models next
// to the text one), and once the route disappears the whole row would go with
// it. Ambiguous matches are left alone as well.
func dshAdoptableProvider(providers []CustomProvider, route DSHProviderRoute, assigned map[string]struct{}) (CustomProvider, bool) {
	target := normalizeProviderBaseURL(route.BaseURL)
	matches := make([]CustomProvider, 0, 1)
	for _, provider := range providers {
		if isDSHManagedProvider(provider.Definition) || !modelsCoveredByRoute(provider.Definition, route) {
			continue
		}
		if _, taken := assigned[provider.Definition.ID]; taken {
			continue
		}
		if provider.Definition.ID == dshProviderID(route.Route) {
			return provider, true
		}
		if target != "" && normalizeProviderBaseURL(provider.Definition.BaseURL) == target {
			matches = append(matches, provider)
		}
	}
	if len(matches) != 1 {
		return CustomProvider{}, false
	}
	return matches[0], true
}

// modelsCoveredByRoute reports whether the route declares every model this
// provider uses, and does so as text models.
func modelsCoveredByRoute(definition custom.Definition, route DSHProviderRoute) bool {
	if len(definition.Models) == 0 {
		return false
	}
	declared := make(map[string]struct{}, len(route.Models))
	for _, model := range route.Models {
		declared[model.ID] = struct{}{}
	}
	for _, model := range definition.Models {
		if model.Kind != generation.KindText {
			return false
		}
		if _, ok := declared[model.ID]; !ok {
			return false
		}
	}
	return true
}

// dshProviderByID returns the provider already stored under id.
func dshProviderByID(providers []CustomProvider, id string) (CustomProvider, bool) {
	for _, provider := range providers {
		if provider.Definition.ID == id {
			return provider, true
		}
	}
	return CustomProvider{}, false
}

// normalizeProviderBaseURL makes relay URLs comparable: DSH may write the same
// endpoint with different trailing slashes or letter case.
func normalizeProviderBaseURL(raw string) string {
	return strings.TrimRight(strings.ToLower(strings.TrimSpace(raw)), "/")
}

// mergeUndescribedModels keeps the models a user added by hand to a managed row.
// The sync owns what the route declares; anything else that only exists locally
// stays, so following DSH never silently drops a model the user configured.
func mergeUndescribedModels(desired, previous []custom.Model) []custom.Model {
	if len(previous) == 0 {
		return desired
	}
	described := make(map[string]struct{}, len(desired))
	for _, model := range desired {
		described[model.ID] = struct{}{}
	}
	merged := append([]custom.Model(nil), desired...)
	for _, model := range previous {
		if _, ok := described[model.ID]; ok {
			continue
		}
		merged = append(merged, model)
	}
	return merged
}

// dshDefinitionEqual compares only the fields the sync owns, so a retained
// route ID or a locally disabled provider does not trigger a write.
func dshDefinitionEqual(left, right custom.Definition) bool {
	a, b := left, right
	a.Enabled, b.Enabled = false, false
	a.Models = append([]custom.Model(nil), left.Models...)
	b.Models = append([]custom.Model(nil), right.Models...)
	for index := range a.Models {
		a.Models[index].RouteID = ""
	}
	for index := range b.Models {
		b.Models[index].RouteID = ""
	}
	aJSON, err := json.Marshal(a)
	if err != nil {
		return false
	}
	bJSON, err := json.Marshal(b)
	if err != nil {
		return false
	}
	return bytes.Equal(aJSON, bJSON)
}

func containsStringFold(values []string, want string) bool {
	for _, value := range values {
		if strings.EqualFold(strings.TrimSpace(value), want) {
			return true
		}
	}
	return false
}

func parseYAMLNode(raw []byte) (*yaml.Node, error) {
	var doc yaml.Node
	if err := yaml.Unmarshal(bytes.TrimPrefix(raw, []byte{0xEF, 0xBB, 0xBF}), &doc); err != nil {
		return nil, err
	}
	return &doc, nil
}

func yamlRootSequence(doc *yaml.Node) []*yaml.Node {
	node := yamlDocumentRoot(doc)
	if node == nil || node.Kind != yaml.SequenceNode {
		return nil
	}
	return node.Content
}

func yamlRootMapping(doc *yaml.Node) *yaml.Node {
	node := yamlDocumentRoot(doc)
	if node == nil || node.Kind != yaml.MappingNode {
		return nil
	}
	return node
}

func yamlDocumentRoot(doc *yaml.Node) *yaml.Node {
	if doc == nil {
		return nil
	}
	if doc.Kind == yaml.DocumentNode {
		if len(doc.Content) == 0 {
			return nil
		}
		return doc.Content[0]
	}
	return doc
}

func yamlMappingValue(node *yaml.Node, key string) *yaml.Node {
	if node == nil || node.Kind != yaml.MappingNode {
		return nil
	}
	for index := 0; index+1 < len(node.Content); index += 2 {
		if strings.TrimSpace(node.Content[index].Value) == key {
			return node.Content[index+1]
		}
	}
	return nil
}

func yamlScalar(node *yaml.Node) string {
	if node == nil || node.Kind != yaml.ScalarNode {
		return ""
	}
	return strings.TrimSpace(node.Value)
}

func yamlInt(node *yaml.Node) int {
	value := yamlScalar(node)
	if value == "" {
		return 0
	}
	parsed, err := strconv.Atoi(value)
	if err != nil {
		return 0
	}
	return parsed
}
