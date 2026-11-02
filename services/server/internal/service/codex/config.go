package codex

import (
	"context"
	"fmt"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/codexapp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/agent"
)

// InspectSessionConfig reads native runtime configuration without creating a thread or turn.
func (r *Runner) InspectSessionConfig(ctx context.Context, _ string, cwd string) (agent.AgentRuntimeConfigResponse, error) {
	result := agent.AgentRuntimeConfigResponse{BackendID: "codex"}
	probe, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	runtime, err := r.resolve(probe)
	if err != nil {
		return result, codexapp.Failure("configuration", err)
	}
	c, err := r.start(probe, runtime.Launch)
	if err != nil {
		return result, codexapp.Failure("configuration", err)
	}
	defer c.Close()
	var config struct {
		Config struct {
			Model     string "json:\"model\""
			Reasoning string "json:\"model_reasoning_effort\""
			Tier      string "json:\"service_tier\""
		} "json:\"config\""
	}
	if err = c.Call(probe, "config/read", map[string]any{"includeLayers": false, "cwd": cwd}, &config); err != nil {
		return result, codexapp.Failure("configuration", err)
	}
	modelOptions := []agent.AgentRuntimeSelectOption{{Value: "local-default", Name: "跟随本机（" + config.Config.Model + "）"}}
	seen := map[string]bool{}
	if config.Config.Model != "" {
		modelOptions = append(modelOptions, agent.AgentRuntimeSelectOption{Value: config.Config.Model, Name: config.Config.Model})
		seen[config.Config.Model] = true
	}
	var list struct {
		Data []struct {
			ID                        string
			Model                     string
			DisplayName               string
			SupportedReasoningEfforts []struct {
				ReasoningEffort string
				Description     string
			}
		}
		NextCursor *string
	}
	if err = c.Call(probe, "model/list", map[string]any{"limit": 100}, &list); err != nil {
		// A configured custom model remains usable even when native discovery is unavailable.
		if config.Config.Model == "" {
			return result, fmt.Errorf("读取 Codex 模型失败: %w", err)
		}
	}
	efforts := []agent.AgentRuntimeSelectOption{{Value: "local-default", Name: "跟随本机"}}
	for _, model := range list.Data {
		value := model.Model
		if value == "" {
			value = model.ID
		}
		if value != "" && !seen[value] {
			name := model.DisplayName
			if name == "" {
				name = value
			}
			modelOptions = append(modelOptions, agent.AgentRuntimeSelectOption{Value: value, Name: name})
			seen[value] = true
		}
		if value == config.Config.Model {
			for _, e := range model.SupportedReasoningEfforts {
				efforts = append(efforts, agent.AgentRuntimeSelectOption{Value: e.ReasoningEffort, Name: e.ReasoningEffort, Description: e.Description})
			}
		}
	}
	if len(efforts) == 1 && config.Config.Reasoning != "" {
		efforts = append(efforts, agent.AgentRuntimeSelectOption{Value: config.Config.Reasoning, Name: config.Config.Reasoning})
	}
	result.Model = selectConfig("model", modelOptions)
	result.Reasoning = selectConfig("reasoning_effort", efforts)
	result.Permission = selectConfig("permission", []agent.AgentRuntimeSelectOption{{Value: "local-default", Name: "跟随本机"}, {Value: "request", Name: "请求批准"}, {Value: "autoReview", Name: "帮我批准 autoReview"}, {Value: "full-access", Name: "完全访问"}})
	result.Speed = selectConfig("service_tier", []agent.AgentRuntimeSelectOption{{Value: "local-default", Name: "跟随本机"}, {Value: "default", Name: "标准"}, {Value: "fast", Name: "快速"}, {Value: "flex", Name: "弹性"}, {Value: "priority", Name: "优先"}})
	return result, nil
}
func selectConfig(id string, options []agent.AgentRuntimeSelectOption) *agent.AgentRuntimeSelectConfig {
	return &agent.AgentRuntimeSelectConfig{ConfigID: id, Name: id, Source: "configOption", CurrentValue: "local-default", Options: options}
}
