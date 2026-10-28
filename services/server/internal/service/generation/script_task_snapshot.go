package generation

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"

	core "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/custom"
)

// customTaskSnapshot records only the connection shape and request definition,
// never credentials. The digest identifies the immutable configuration used at
// task submission. Every async-media protocol needs this protection: an upstream
// task is polled through the same endpoint that accepted it, even if the provider
// is later edited to point somewhere else.
func customTaskSnapshot(route core.ModelRoute) (string, string) {
	provider, ok := route.RuntimeProvider.(*custom.AsyncMediaProvider)
	if !ok || !custom.IsAsyncMediaProtocol(provider.Model.Protocol) {
		return "", ""
	}
	model := provider.Model
	model.RouteID = route.ID
	model.Metadata = nil
	model.Extra = nil
	model.ProtocolGroup = ""
	model.ProtocolOverride = ""
	definition := custom.Definition{
		SchemaVersion: 2, ID: provider.Definition.ID, Name: provider.Definition.Name,
		BaseURL: provider.Definition.BaseURL, Enabled: true, Auth: provider.Definition.Auth,
		Models: []custom.Model{model},
	}
	data, err := json.Marshal(definition)
	if err != nil {
		return "", ""
	}
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:]), string(data)
}

func (workflow *GenerationService) customRouteForStoredTask(task GenerationTaskRecord) (core.ModelRoute, error) {
	data := []byte(task.ProviderConfigSnapshotJSON)
	sum := sha256.Sum256(data)
	if task.ProviderConfigVersion != hex.EncodeToString(sum[:]) {
		return core.ModelRoute{}, fmt.Errorf("任务配置版本校验失败")
	}
	var definition custom.Definition
	if err := json.Unmarshal(data, &definition); err != nil || len(definition.Models) != 1 {
		return core.ModelRoute{}, fmt.Errorf("任务配置无法读取")
	}
	if err := definition.Validate(); err != nil {
		return core.ModelRoute{}, fmt.Errorf("任务配置无效: %w", err)
	}
	model := definition.NormalizeModel(definition.Models[0])
	route := definition.Route(model)
	if !custom.IsAsyncMediaProtocol(model.Protocol) || route.ID != task.RouteID {
		return core.ModelRoute{}, fmt.Errorf("任务路由与保存的配置不符")
	}
	key := ""
	if definition.NeedsAPIKey() {
		if workflow.settings == nil {
			return core.ModelRoute{}, fmt.Errorf("供应商凭据不可用")
		}
		var err error
		key, _, err = workflow.settings.GetAPIKey(context.Background(), custom.KeyName(definition.ID))
		if err != nil || key == "" {
			return core.ModelRoute{}, fmt.Errorf("供应商凭据不可用")
		}
	}
	route.RuntimeProvider = &custom.AsyncMediaProvider{Definition: definition, Model: model, APIKey: key}
	route.Configured = true
	return route, nil
}
