package settings

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/custom"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
)

// CustomProviderTestRequest explicitly selects a model, revision and billable operation.
type CustomProviderTestRequest struct {
	TaskID         string                      `json:"taskId,omitempty"`
	Revision       string                      `json:"revision"`
	ModelID        string                      `json:"modelId"`
	Protocol       string                      `json:"protocol"`
	Operation      string                      `json:"operation"`
	Prompt         string                      `json:"prompt"`
	ReferenceURLs  []string                    `json:"referenceURLs,omitempty"`
	ReferenceMedia []generation.ReferenceMedia `json:"referenceMedia,omitempty"`
	Params         map[string]any              `json:"params,omitempty"`
}

// TestCustomProvider records only the selected model operation, never a platform-wide success.
func (service *Settings) TestCustomProvider(ctx context.Context, id string, input CustomProviderTestRequest) (CustomProviderTest, error) {
	item, raw, err := service.customProviderRecord(id)
	if err != nil {
		return CustomProviderTest{}, err
	}
	if item.Revision != input.Revision {
		return CustomProviderTest{}, domain.ErrSettingsRevisionConflict
	}
	var selected custom.Model
	found := false
	for _, model := range item.Definition.RuntimeModels() {
		if model.ID == input.ModelID && model.Protocol == input.Protocol {
			selected = model
			found = true
			break
		}
	}
	if !found {
		for _, candidate := range item.Definition.Models {
			if candidate.ID == input.ModelID && candidate.Kind == generation.Kind("unknown") {
				return CustomProviderTest{}, fmt.Errorf("%w: 模型输出类型未知，请在配置中声明 capabilities.output 后测试", custom.ErrInvalid)
			}
		}
		return CustomProviderTest{}, fmt.Errorf("%w: 模型不存在", custom.ErrInvalid)
	}
	definition, model, key, err := service.ResolveCustomRoute(ctx, item.Definition.RouteID(selected))
	if err != nil {
		return CustomProviderTest{}, err
	}
	if input.Operation != "text" && input.Operation != "generate" && input.Operation != "edit" && input.Operation != "reference" {
		return CustomProviderTest{}, fmt.Errorf("%w: 测试操作无效", custom.ErrInvalid)
	}
	resumeIndex := -1
	if input.TaskID != "" {
		for index, previous := range item.Tests {
			if previous.Pending && previous.TaskID == input.TaskID && previous.Revision == item.Revision &&
				previous.ModelID == model.ID && previous.Protocol == model.Protocol && previous.Operation == input.Operation {
				resumeIndex = index
				break
			}
		}
		if resumeIndex < 0 || !custom.IsAsyncProtocol(model.Protocol) {
			return CustomProviderTest{}, fmt.Errorf("%w: 没有可继续查询的模型任务", custom.ErrInvalid)
		}
	}
	references := len(input.ReferenceURLs) + len(input.ReferenceMedia)
	if (model.Kind == generation.KindText) != (input.Operation == "text") ||
		((input.Operation == "edit" || input.Operation == "reference") && references == 0 && resumeIndex < 0) ||
		(model.Protocol == custom.Images && input.Operation == "generate" && references > 0) {
		return CustomProviderTest{}, fmt.Errorf("%w: 测试操作与模型不匹配", custom.ErrInvalid)
	}
	operationCtx, cancel := context.WithTimeout(ctx, 180*time.Second)
	defer cancel()
	if strings.TrimSpace(input.Prompt) == "" {
		input.Prompt = "Reply with OK."
	}
	result := CustomProviderTest{Revision: item.Revision, ModelID: model.ID, Protocol: model.Protocol, Operation: input.Operation, TaskID: input.TaskID, TestedAt: time.Now().UTC()}
	if model.Kind == generation.KindText {
		if model.Protocol == custom.ScriptedHTTP {
			generated, generateErr := (&custom.AsyncMediaProvider{Definition: definition, Model: model, APIKey: key}).Generate(operationCtx, generation.Request{Kind: model.Kind, Model: model.ID, Prompt: input.Prompt, ReferenceURLs: input.ReferenceURLs, ReferenceMedia: input.ReferenceMedia, Params: input.Params})
			result.Text, err = generated.Text, generateErr
		} else {
			result.Text, err = testCustomText(operationCtx, definition, model, key, input)
		}
	} else {
		var provider generation.Provider
		switch {
		case model.Protocol == custom.ComfyUI:
			provider = &custom.ComfyUIProvider{Definition: definition, Model: model}
		case custom.IsAsyncMediaProtocol(model.Protocol):
			provider = &custom.AsyncMediaProvider{Definition: definition, Model: model, APIKey: key}
		default:
			provider = &custom.ImageProvider{Definition: definition, Model: model, APIKey: key}
		}
		request := generation.Request{Kind: model.Kind, Model: model.ID, RouteID: definition.RouteID(model), Prompt: input.Prompt, ReferenceURLs: input.ReferenceURLs, ReferenceMedia: input.ReferenceMedia, Params: input.Params}
		result.Artifacts, err = testCustomMedia(operationCtx, provider, definition, model, key, request, input.TaskID)
		var pending *pendingCustomMediaTest
		if errors.As(err, &pending) {
			result.TaskID = pending.taskID
			result.Pending = true
			err = nil
		}
	}
	result.Passed = err == nil && !result.Pending
	result.Message = "生成完成，结果已验证"
	if result.Pending {
		result.Message = "任务已提交，结果尚未验证；继续查询同一任务，不会再次提交。"
	} else if err != nil {
		result.Message = custom.SafeError(err.Error(), key)
		if errors.Is(err, context.DeadlineExceeded) && result.TaskID == "" {
			result.Message = "提交结果不确定；请先在中转后台核对，避免重复提交扣费。"
		}
	}
	if resumeIndex >= 0 {
		item.Tests[resumeIndex] = result
	} else {
		item.Tests = append(item.Tests, result)
	}
	encoded, marshalErr := json.Marshal(item)
	if marshalErr != nil {
		return result, marshalErr
	}
	next := string(encoded)
	store, ok := service.appSettings.(customProviderStore)
	if !ok {
		return result, ErrAppSettingStoreMissing
	}
	saveCtx, saveCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer saveCancel()
	if err := store.CompareAndSwapAppSettingWithKey(saveCtx, customProviderPrefix+id, &raw, &next, custom.KeyName(id), nil); err != nil {
		return result, err
	}
	return result, nil
}
