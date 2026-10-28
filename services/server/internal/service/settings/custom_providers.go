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
	"strings"
	"time"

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
	for index := range item.Tests {
		if item.Tests[index].Revision == "" {
			item.Tests[index].Revision = item.Revision
		}
	}
	return item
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
