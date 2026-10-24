package settings

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/url"
	"strings"
	"time"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/custom"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/multimodal"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
)

// CustomModelDiscovery describes an unsaved or existing connection to inspect.
type CustomModelDiscovery struct {
	ProviderID string  `json:"providerId,omitempty"`
	Revision   string  `json:"revision,omitempty"`
	BaseURL    string  `json:"baseURL"`
	Protocol   string  `json:"protocol"`
	APIKey     *string `json:"apiKey,omitempty"`
}

// DiscoveredCustomModel deliberately excludes unverified capability claims.
// Kind 只是从上游字段推断出的“可能类别”，用于给候选列表预选协议，
// 不代表该模型真的支持对应能力；保存后仍需用户确认协议。
type DiscoveredCustomModel struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Kind generation.Kind `json:"kind,omitempty"`
}

// discoveryVideoNameHints 是判定视频模型的名字兜底关键词。
//
// 为什么需要兜底：上游聚合平台常把视频模型标成 category:"chat"，
// 例如 token6688 返回里的 kling-v3 / minimax-h3 / pixverse-v6 / wan-3-0 /
// happyhorse-1-1，它们的 capabilities 只有 ["text"]，只看官方字段会漏掉整批
// 视频模型，用户就会遇到“配了供应商却选不到视频模型”。
// 判定规则与取舍见 docs/dev/custom-provider-video-import.md。
var discoveryVideoNameHints = []string{
	"video", "kling", "veo", "sora", "seedance",
	"wan", "pixverse", "hailuo", "cvk", "vidu",
}

// classifyDiscoveredKind 把上游模型的类别线索收敛成一个 generation.Kind。
//
// 判定顺序：category → group_name → capabilities → supported_endpoint_types →
// 名字兜底。前四步命中即返回；"chat"/"text" 不作为最终结论，因为上游会用它
// 标记实际是视频的模型，交给名字兜底再判一次。
func classifyDiscoveredKind(id, category string, capabilities, supportedEndpointTypes []string, groupName string) generation.Kind {
	// 官方显式字段优先，顺序固定，避免同一模型因字段顺序不同得到不同结论。
	signals := make([]string, 0, 2+len(capabilities)+len(supportedEndpointTypes))
	signals = append(signals, category, groupName)
	signals = append(signals, capabilities...)
	signals = append(signals, supportedEndpointTypes...)

	for _, signal := range signals {
		switch generation.Kind(strings.ToLower(strings.TrimSpace(signal))) {
		case generation.KindVideo:
			return generation.KindVideo
		case generation.KindImage:
			return generation.KindImage
		case generation.KindAudio:
			return generation.KindAudio
		case generation.KindText, "chat":
			// 继续看后面的字段与名字兜底，别急着定性。
			continue
		}
	}

	lowerID := strings.ToLower(id)
	for _, hint := range discoveryVideoNameHints {
		if strings.Contains(lowerID, hint) {
			return generation.KindVideo
		}
	}
	return generation.KindText
}

// DiscoverCustomModels fetches protocol model listings without saving a definition.
func (service *Settings) DiscoverCustomModels(ctx context.Context, input CustomModelDiscovery) ([]DiscoveredCustomModel, error) {
	if err := custom.ValidateURL(input.BaseURL); err != nil {
		return nil, err
	}
	if !isSupportedProtocol(input.Protocol) {
		return nil, fmt.Errorf("%w: 不支持的协议", custom.ErrInvalid)
	}
	key := ""
	if input.APIKey != nil {
		key = strings.TrimSpace(*input.APIKey)
	} else if input.ProviderID != "" {
		item, _, err := service.customProviderRecord(input.ProviderID)
		if err != nil {
			return nil, err
		}
		if input.Revision != item.Revision {
			return nil, domain.ErrSettingsRevisionConflict
		}
		if strings.TrimRight(input.BaseURL, "/") != strings.TrimRight(item.Definition.BaseURL, "/") {
			return nil, fmt.Errorf("%w: 更改地址后请重新填写密钥再获取模型", custom.ErrInvalid)
		}
		key, _, err = service.apiKeys.Get(custom.KeyName(input.ProviderID))
		if err != nil {
			return nil, err
		}
	}
	if key == "" || strings.ContainsAny(key, "\r\n") {
		return nil, ErrAPIKeyRequired
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	result := []DiscoveredCustomModel{}
	seen := map[string]bool{}
	cursor := ""
	for page := 0; page < 20; page++ {
		path := "/models"
		if cursor != "" {
			path += "?after_id=" + url.QueryEscape(cursor)
		}
		resp, err := custom.Request(ctx, nil, input.BaseURL, path, input.Protocol, key, "", nil)
		if err != nil {
			return nil, err
		}
		var payload struct {
			Data []struct {
				ID          string `json:"id"`
				DisplayName string `json:"display_name"`
				// 以下四个字段是各家聚合平台标类别的不同写法，缺一不可：
				// category 见 token6688，supported_endpoint_types / group_name
				// 见 lingdongapi，capabilities 见兼容 OpenAI 的聚合网关。
				Category              string   `json:"category"`
				Capabilities          []string `json:"capabilities"`
				SupportedEndpointType []string `json:"supported_endpoint_types"`
				GroupName             string   `json:"group_name"`
			} `json:"data"`
			HasMore bool   `json:"has_more"`
			LastID  string `json:"last_id"`
		}
		err = json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&payload)
		_ = resp.Body.Close()
		if err != nil || payload.Data == nil {
			return nil, fmt.Errorf("模型列表格式无效，可手动添加模型")
		}
		for _, item := range payload.Data {
			if item.ID == "" || seen[item.ID] {
				continue
			}
			seen[item.ID] = true
			name := item.DisplayName
			if name == "" {
				name = item.ID
			}
			result = append(result, DiscoveredCustomModel{
				ID:   item.ID,
				Name: name,
				Kind: classifyDiscoveredKind(item.ID, item.Category, item.Capabilities, item.SupportedEndpointType, item.GroupName),
			})
		}
		if input.Protocol != custom.Anthropic || !payload.HasMore {
			return result, nil
		}
		if payload.LastID == "" || payload.LastID == cursor {
			return nil, fmt.Errorf("模型列表分页游标无效")
		}
		cursor = payload.LastID
	}
	return nil, fmt.Errorf("模型列表分页过多，可手动添加模型")
}

// isSupportedProtocol reports whether a discovery request names a known wire
// protocol. The list lives in the custom package so a new protocol is added once.
func isSupportedProtocol(protocol string) bool {
	for _, value := range custom.ProtocolValues {
		if value == protocol {
			return true
		}
	}
	return false
}

// CustomProviderTestRequest explicitly selects a model, revision and billable operation.
type CustomProviderTestRequest struct {
	Revision      string         `json:"revision"`
	ModelID       string         `json:"modelId"`
	Protocol      string         `json:"protocol"`
	Operation     string         `json:"operation"`
	Prompt        string         `json:"prompt"`
	ReferenceURLs []string       `json:"referenceURLs,omitempty"`
	Params        map[string]any `json:"params,omitempty"`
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
	for _, model := range item.Definition.Models {
		if model.ID == input.ModelID && model.Protocol == input.Protocol {
			selected = model
			found = true
			break
		}
	}
	if !found {
		return CustomProviderTest{}, fmt.Errorf("%w: 模型不存在", custom.ErrInvalid)
	}
	definition, model, key, err := service.ResolveCustomRoute(ctx, item.Definition.RouteID(selected))
	if err != nil {
		return CustomProviderTest{}, err
	}
	if input.Operation != "text" && input.Operation != "generate" && input.Operation != "edit" {
		return CustomProviderTest{}, fmt.Errorf("%w: 测试操作无效", custom.ErrInvalid)
	}
	// A ComfyUI workflow takes references as optional inputs rather than as an
	// edit operation, so the image-model ref rules do not apply to it.
	comfyUI := model.Protocol == custom.ComfyUI
	if (model.Kind == generation.KindText) != (input.Operation == "text") ||
		(!comfyUI && input.Operation == "edit" && len(input.ReferenceURLs) == 0) ||
		(!comfyUI && input.Operation == "generate" && len(input.ReferenceURLs) > 0) {
		return CustomProviderTest{}, fmt.Errorf("%w: 测试操作与模型不匹配", custom.ErrInvalid)
	}
	ctx, cancel := context.WithTimeout(ctx, 180*time.Second)
	defer cancel()
	if strings.TrimSpace(input.Prompt) == "" {
		input.Prompt = "Reply with OK."
	}
	if comfyUI {
		_, err = (&custom.ComfyUIProvider{Definition: definition, Model: model}).Generate(ctx, generation.Request{Prompt: input.Prompt, ReferenceURLs: input.ReferenceURLs, Params: input.Params})
	} else if model.Kind == generation.KindText {
		_, err = (&custom.TextProvider{Definition: definition, Model: model, APIKey: key}).Generate(ctx, multimodal.GenerateRequest{Messages: []multimodal.Message{{Role: multimodal.RoleUser, Parts: []multimodal.Part{{Modality: multimodal.ModalityText, Text: input.Prompt}}}}})
	} else if model.Kind == generation.KindVideo || model.Kind == generation.KindAudio {
		_, err = (&custom.AsyncMediaProvider{Definition: definition, Model: model, APIKey: key}).Generate(ctx, generation.Request{Prompt: input.Prompt, ReferenceURLs: input.ReferenceURLs, Params: input.Params})
	} else {
		_, err = (&custom.ImageProvider{Definition: definition, Model: model, APIKey: key}).Generate(ctx, generation.Request{Prompt: input.Prompt, ReferenceURLs: input.ReferenceURLs, Params: input.Params})
	}
	result := CustomProviderTest{ModelID: model.ID, Protocol: model.Protocol, Operation: input.Operation, Passed: err == nil, Message: "调用通过", TestedAt: time.Now().UTC()}
	if custom.IsAsyncProtocol(model.Protocol) && err == nil {
		// An accepted task proves submission only; the render itself is still running.
		result.Message = "任务已提交，生成结果需在对话中查看"
	}
	if err != nil {
		result.Message = custom.SafeError(err.Error(), key)
	}
	item.Tests = append(item.Tests, result)
	if len(item.Tests) > 20 {
		item.Tests = item.Tests[len(item.Tests)-20:]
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
	if err := store.CompareAndSwapAppSettingWithKey(ctx, customProviderPrefix+id, &raw, &next, custom.KeyName(id), nil); err != nil {
		return result, err
	}
	return result, nil
}
