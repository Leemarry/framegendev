package settings

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/custom"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
)

const customProviderPrefix = "generation.custom-provider."

// ErrCustomProviderNotFound is returned for deleted or unknown custom connections.
var ErrCustomProviderNotFound = errors.New("自定义供应商不存在")

// ErrCustomProviderInUse blocks deletion while a generation task still polls
// this supplier. Deleting the definition also deletes the only credential that
// can resume the upstream task.
var ErrCustomProviderInUse = errors.New("自定义供应商仍有关联的进行中任务")

// CustomProviderTaskUsageChecker reports active generation tasks for a provider ID.
type CustomProviderTaskUsageChecker func(context.Context, string) (int, error)

var customRouteSuffixPattern = regexp.MustCompile(`^(.*)-([0-9a-f]{24})$`)
var customProviderHostCleaner = regexp.MustCompile(`[^a-z0-9]+`)

func customProviderHostKey(rawURL string) string {
	parsed, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || parsed.Hostname() == "" {
		return ""
	}
	return strings.Trim(customProviderHostCleaner.ReplaceAllString(strings.ToLower(parsed.Hostname()), "-"), "-")
}

func customRouteSuffix(routeID string) (string, string, bool) {
	matches := customRouteSuffixPattern.FindStringSubmatch(strings.TrimSpace(routeID))
	if len(matches) != 3 {
		return "", "", false
	}
	return matches[1], matches[2], true
}

type customProviderStore interface {
	ListAppSettingsByPrefix(context.Context, string) ([]string, error)
	CompareAndSwapAppSettingWithKey(context.Context, string, *string, *string, string, *string) error
}

// CustomProviderTest records one model operation against one exact configuration revision.
type CustomProviderTest struct {
	TaskID    string                       `json:"taskId,omitempty"`
	Pending   bool                         `json:"pending,omitempty"`
	Revision  string                       `json:"revision,omitempty"`
	ModelID   string                       `json:"modelId"`
	Protocol  string                       `json:"protocol"`
	Operation string                       `json:"operation"`
	Passed    bool                         `json:"passed"`
	Message   string                       `json:"message"`
	TestedAt  time.Time                    `json:"testedAt"`
	Text      string                       `json:"text,omitempty"`
	Artifacts []CustomProviderTestArtifact `json:"artifacts,omitempty"`
}

// CustomProviderTestArtifact records validated output without persisting test media.
type CustomProviderTestArtifact struct {
	Kind     string `json:"kind"`
	MIMEType string `json:"mimeType,omitempty"`
	Bytes    int64  `json:"bytes"`
}

// CustomProvider contains the portable definition and local, credential-free status.
type CustomProvider struct {
	Definition custom.Definition    `json:"definition"`
	Revision   string               `json:"revision"`
	Configured bool                 `json:"configured"`
	Masked     string               `json:"masked,omitempty"`
	Tests      []CustomProviderTest `json:"tests"`
}

func (item CustomProvider) normalized() CustomProvider {
	item.Definition = item.Definition.Migrate()
	item.Definition.Models = repairDiscoveredModelKinds(item.Definition.Models)
	for index := range item.Tests {
		if item.Tests[index].Revision == "" {
			item.Tests[index].Revision = item.Revision
		}
	}
	return item
}

// repairDiscoveredModelKinds 重新判定已保存模型的产物类型，修掉历史上按
// category:"chat" 误判成 text 的出图/出片模型。
//
// 为什么要在读取时修，而不是只修新发现：模型类型在发现阶段就写进了配置，
// 已经保存的错误记录不会因为判定函数改了就自己变好；用户看到的下拉读的是
// 存量配置，不迁移就等于没修。
//
// 必须同时纠正 capabilities.output：Definition.RuntimeModels() 用它展开路由，
// 只要它还写着 ["text"]，改 Kind 也不会生效——这正是第一次修复没起作用的原因。
//
// 只动 kind / protocol / protocolGroup / capabilities.output 这些派生字段，
// 保留 id、参数、参考图上限等用户配置；判定没有结论时保持原值。
func repairDiscoveredModelKinds(models []custom.Model) []custom.Model {
	var repaired []custom.Model
	for index, model := range models {
		if model.Kind != generation.KindText {
			// 只复核被判成 text 的模型：其余类型是显式声明的产物类型，
			// 重新猜测只会把正确结果改坏。
			continue
		}
		kind := classifyDiscoveredKind(model.ID, "", nil, nil, "")
		if kind == generation.Kind("unknown") || kind == generation.KindText {
			continue
		}
		if repaired == nil {
			// 首次改动才复制，避免没有修复时也分配一份新切片。
			repaired = slices.Clone(models)
		}
		fixed := model
		fixed.Kind = kind
		switch kind {
		case generation.KindImage:
			fixed.Protocol = custom.Images
			fixed.ProtocolGroup = string(generation.KindImage)
		case generation.KindVideo:
			fixed.Protocol = custom.Videos
			fixed.ProtocolGroup = string(generation.KindVideo)
		case generation.KindAudio:
			fixed.Protocol = custom.Audios
			fixed.ProtocolGroup = string(generation.KindAudio)
		}
		fixed.Capabilities = repairedOutputs(model.Capabilities, kind)
		repaired[index] = fixed
	}
	if repaired == nil {
		return models
	}
	return repaired
}

// repairedOutputs 把 capabilities.output 里的错误 text 声明换成真实产物类型。
//
// 只替换 output：input 是「模型能接受什么」，与产物类型无关（出图模型同样收
// 文本提示词），改写它会让参考图能力凭空变化。
func repairedOutputs(caps *custom.Capabilities, kind generation.Kind) *custom.Capabilities {
	if caps == nil {
		return nil
	}
	outputs := make([]generation.Kind, 0, len(caps.Output)+1)
	replaced := false
	for _, output := range caps.Output {
		if output == generation.KindText && !replaced {
			outputs = append(outputs, kind)
			replaced = true
			continue
		}
		outputs = append(outputs, output)
	}
	if !replaced {
		// 没有 text 声明就不用动，避免重复追加同一个 kind。
		return caps
	}
	fixed := *caps
	fixed.Output = outputs
	return &fixed
}

// CustomProviderMutation saves a definition and optionally replaces its credential.
type CustomProviderMutation struct {
	Definition custom.Definition `json:"definition"`
	Revision   string            `json:"revision"`
	APIKey     *string           `json:"apiKey,omitempty"`
}

func newCustomRevision() (string, error) {
	var value [16]byte
	if _, err := rand.Read(value[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(value[:]), nil
}

// ListCustomProviders returns definitions without exposing credentials.
func (service *Settings) ListCustomProviders(ctx context.Context) ([]CustomProvider, error) {
	// 目录、选择器都从这里取供应商，顺手对齐 DSH 配置：用户改完 DSH 之后，
	// 任何一次读取都能看到最新结果，不需要先进设置页点同步。
	service.syncDSHProvidersIfChanged(ctx)
	result := []CustomProvider{}
	store, ok := service.appSettings.(customProviderStore)
	if !ok {
		return result, nil
	}
	values, err := store.ListAppSettingsByPrefix(ctx, customProviderPrefix)
	if err != nil {
		return nil, err
	}
	for _, value := range values {
		var item CustomProvider
		if err := json.Unmarshal([]byte(value), &item); err != nil {
			return nil, fmt.Errorf("reading custom provider: %w", err)
		}
		item = item.normalized()
		key, _, err := service.apiKeys.Get(custom.KeyName(item.Definition.ID))
		if err != nil {
			return nil, err
		}
		item.Definition, err = sanitizeCustomDefinition(item.Definition, key)
		if err != nil {
			return nil, err
		}
		// A definition that authenticates nothing (a local ComfyUI instance) is
		// complete without ever storing a credential.
		item.Configured = strings.TrimSpace(key) != "" || !item.Definition.NeedsAPIKey()
		if strings.TrimSpace(key) != "" {
			item.Masked = "••••••••"
		}
		if item.Tests == nil {
			item.Tests = []CustomProviderTest{}
		}
		result = append(result, item)
	}
	return result, nil
}

func (service *Settings) customProviderRecord(id string) (CustomProvider, string, error) {
	if service.appSettings == nil {
		return CustomProvider{}, "", ErrAppSettingStoreMissing
	}
	raw, found, err := service.appSettings.GetAppSetting(customProviderPrefix + id)
	if err != nil {
		return CustomProvider{}, "", err
	}
	if !found {
		return CustomProvider{}, "", ErrCustomProviderNotFound
	}
	var item CustomProvider
	if err := json.Unmarshal([]byte(raw), &item); err != nil {
		return item, "", err
	}
	item = item.normalized()
	key, _, err := service.apiKeys.Get(custom.KeyName(item.Definition.ID))
	if err != nil {
		return item, "", err
	}
	item.Definition, err = sanitizeCustomDefinition(item.Definition, key)
	if err != nil {
		return item, "", err
	}
	return item, raw, nil
}

// SaveCustomProvider atomically creates or revises a definition and credential.
func (service *Settings) SaveCustomProvider(ctx context.Context, id string, input CustomProviderMutation) (CustomProvider, error) {
	existingKey, _, err := service.apiKeys.Get(custom.KeyName(input.Definition.ID))
	if err != nil {
		return CustomProvider{}, err
	}
	knownKeys := []string{existingKey}
	if input.APIKey != nil {
		knownKeys = append(knownKeys, strings.TrimSpace(*input.APIKey))
	}
	input.Definition, err = sanitizeCustomDefinition(input.Definition, knownKeys...)
	if err != nil {
		return CustomProvider{}, err
	}
	store, ok := service.appSettings.(customProviderStore)
	if !ok {
		return CustomProvider{}, ErrAppSettingStoreMissing
	}
	if input.APIKey != nil {
		key := strings.TrimSpace(*input.APIKey)
		if strings.ContainsAny(key, "\r\n") {
			return CustomProvider{}, fmt.Errorf("%w: API Key 格式无效", custom.ErrInvalid)
		}
		input.APIKey = &key
	}
	var previous *string
	tests := []CustomProviderTest{}
	if id != "" {
		if id != input.Definition.ID {
			return CustomProvider{}, fmt.Errorf("%w: 创建后不能更改供应商 ID", custom.ErrInvalid)
		}
		current, raw, err := service.customProviderRecord(id)
		if err != nil {
			return CustomProvider{}, err
		}
		if input.Revision == "" || current.Revision != input.Revision {
			return CustomProvider{}, domain.ErrSettingsRevisionConflict
		}
		previous = &raw
		tests = current.Tests
		retainCustomRouteIDs(&input.Definition, current.Definition)
	}
	if err := input.Definition.Validate(); err != nil {
		return CustomProvider{}, err
	}
	input.Definition = input.Definition.Migrate()
	revision, err := newCustomRevision()
	if err != nil {
		return CustomProvider{}, err
	}
	item := CustomProvider{Definition: input.Definition, Revision: revision, Tests: tests}
	encoded, err := json.Marshal(item)
	if err != nil {
		return item, err
	}
	next := string(encoded)
	if err := store.CompareAndSwapAppSettingWithKey(ctx, customProviderPrefix+input.Definition.ID, previous, &next, custom.KeyName(input.Definition.ID), input.APIKey); err != nil {
		return CustomProvider{}, err
	}
	key, _, err := service.apiKeys.Get(custom.KeyName(input.Definition.ID))
	if err != nil {
		return CustomProvider{}, err
	}
	// A local ComfyUI definition is usable without a stored credential.
	item.Configured = strings.TrimSpace(key) != "" || !item.Definition.NeedsAPIKey()
	if strings.TrimSpace(key) != "" {
		item.Masked = "••••••••"
	}
	return item, nil
}

// DeleteCustomProvider deletes its definition and credential with revision checking.
func (service *Settings) DeleteCustomProvider(ctx context.Context, id, revision string) error {
	item, raw, err := service.customProviderRecord(id)
	if err != nil {
		return err
	}
	if revision == "" || item.Revision != revision {
		return domain.ErrSettingsRevisionConflict
	}
	if service.customProviderTaskUsage != nil {
		count, err := service.customProviderTaskUsage(ctx, item.Definition.ProviderID())
		if err != nil {
			return fmt.Errorf("检查供应商关联任务: %w", err)
		}
		if count > 0 {
			return fmt.Errorf("%w（%d 个任务进行中）", ErrCustomProviderInUse, count)
		}
	}
	store, ok := service.appSettings.(customProviderStore)
	if !ok {
		return ErrAppSettingStoreMissing
	}
	return store.CompareAndSwapAppSettingWithKey(ctx, customProviderPrefix+id, &raw, nil, custom.KeyName(id), nil)
}

// SetCustomProviderKey changes credentials and invalidates previous verification.
func (service *Settings) SetCustomProviderKey(ctx context.Context, id, revision, key string) (CustomProvider, error) {
	item, _, err := service.customProviderRecord(id)
	if err != nil {
		return CustomProvider{}, err
	}
	return service.SaveCustomProvider(ctx, id, CustomProviderMutation{Definition: item.Definition, Revision: revision, APIKey: &key})
}

func (service *Settings) customProviderRouteKey(ctx context.Context, item CustomProvider) (string, error) {
	if !item.Definition.Enabled {
		return "", fmt.Errorf("供应商已停用")
	}
	key, _, err := service.apiKeys.Get(custom.KeyName(item.Definition.ID))
	if err != nil {
		return "", err
	}
	// Verify a consistent snapshot if a concurrent writer changed the key or definition.
	latest, _, err := service.customProviderRecord(item.Definition.ID)
	if err != nil {
		return "", err
	}
	if latest.Revision != item.Revision {
		return "", domain.ErrSettingsRevisionConflict
	}
	if strings.TrimSpace(key) == "" && item.Definition.NeedsAPIKey() {
		return "", ErrAPIKeyRequired
	}
	return key, nil
}

// ResolveCustomRoute returns a definition/model/key snapshot for an enabled route.
func (service *Settings) ResolveCustomRoute(ctx context.Context, routeID string) (custom.Definition, custom.Model, string, error) {
	items, err := service.ListCustomProviders(ctx)
	if err != nil {
		return custom.Definition{}, custom.Model{}, "", err
	}
	for _, item := range items {
		for _, model := range item.Definition.RuntimeModels() {
			if item.Definition.RouteID(model) != routeID {
				continue
			}
			key, err := service.customProviderRouteKey(ctx, item)
			if err != nil {
				return custom.Definition{}, custom.Model{}, "", err
			}
			return item.Definition, model, key, nil
		}
	}
	return custom.Definition{}, custom.Model{}, "", ErrCustomProviderNotFound
}

// ResolveMigratedCustomRoute recovers a task whose provider was deleted and
// re-created under a new ID. The route hash is stable for a protocol/model pair;
// the old provider ID is matched against the current provider's base-URL host.
// This only succeeds when exactly one current provider matches, so an ambiguous
// setup fails closed instead of polling the wrong account.
func (service *Settings) ResolveMigratedCustomRoute(ctx context.Context, routeID, modelID string) (custom.Definition, custom.Model, string, error) {
	providerPart, suffix, ok := customRouteSuffix(routeID)
	if !ok || !strings.HasPrefix(providerPart, "custom-") || strings.TrimSpace(modelID) == "" {
		return custom.Definition{}, custom.Model{}, "", ErrCustomProviderNotFound
	}
	legacyHostKey := strings.Trim(customProviderHostCleaner.ReplaceAllString(strings.ToLower(strings.TrimPrefix(providerPart, "custom-")), "-"), "-")
	if legacyHostKey == "" {
		return custom.Definition{}, custom.Model{}, "", ErrCustomProviderNotFound
	}
	items, err := service.ListCustomProviders(ctx)
	if err != nil {
		return custom.Definition{}, custom.Model{}, "", err
	}
	type candidate struct {
		item  CustomProvider
		model custom.Model
	}
	matches := []candidate{}
	for _, item := range items {
		if !item.Definition.Enabled || customProviderHostKey(item.Definition.BaseURL) != legacyHostKey {
			continue
		}
		for _, model := range item.Definition.RuntimeModels() {
			if model.ID != modelID {
				continue
			}
			_, candidateSuffix, ok := customRouteSuffix(item.Definition.RouteID(model))
			if !ok || candidateSuffix != suffix {
				continue
			}
			matches = append(matches, candidate{item: item, model: model})
		}
	}
	if len(matches) == 0 {
		return custom.Definition{}, custom.Model{}, "", ErrCustomProviderNotFound
	}
	if len(matches) > 1 {
		return custom.Definition{}, custom.Model{}, "", fmt.Errorf("有多个同域名供应商可匹配旧任务，请指定供应商")
	}
	match := matches[0]
	key, err := service.customProviderRouteKey(ctx, match.item)
	if err != nil {
		return custom.Definition{}, custom.Model{}, "", err
	}
	return match.item.Definition, match.model, key, nil
}
