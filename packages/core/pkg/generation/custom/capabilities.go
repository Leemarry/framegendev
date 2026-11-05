package custom

import (
	"fmt"
	"slices"
	"sort"
	"strconv"
	"strings"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/internal/adapterutil"
)

// Mode semantics are shared by declaration validation and request validation.
var videoModes = map[string]struct {
	label    string
	min, max int
	frames   bool
}{
	"text":               {"文生视频", 0, 0, false},
	"singleImage":        {"单图参考", 1, 1, false},
	"mixed":              {"多图参考", 1, 30, false},
	"endFrameOptional":   {"尾帧可选", 1, 2, true},
	"startFrameOptional": {"首帧可选", 1, 2, true},
	"startEndRequired":   {"首尾帧必填", 2, 2, true},
}

func modelPixelOptions(m Model) ([]string, []string) {
	resolutions, ratios := m.Resolutions, m.Ratios
	if len(resolutions) == 0 {
		for resolution := range m.Pixels {
			resolutions = append(resolutions, resolution)
		}
		sort.Strings(resolutions)
	}
	if len(ratios) == 0 {
		for _, resolution := range resolutions {
			for ratio := range m.Pixels[resolution] {
				if !slices.Contains(ratios, ratio) {
					ratios = append(ratios, ratio)
				}
			}
		}
		sort.Strings(ratios)
	}
	return resolutions, ratios
}

func modelParamCombos(m Model) []generation.ParamCombo {
	combos := append([]generation.ParamCombo(nil), m.ParamCombos...)
	if len(m.Pixels) == 0 {
		return combos
	}
	resolutions, ratios := modelPixelOptions(m)
	combo := generation.ParamCombo{Params: []string{"resolution", "aspectRatio"}}
	for _, resolution := range resolutions {
		for _, ratio := range ratios {
			if _, ok := m.Pixels.Pixel(resolution, ratio); ok {
				combo.Allowed = append(combo.Allowed, []string{resolution, ratio})
			}
		}
	}
	return append(combos, combo)
}

func validateCapabilities(m Model) error {
	params := routeParams(m)
	byName := map[string]generation.ParamSpec{}
	for _, param := range params {
		byName[param.Name] = param
		seen := map[string]bool{}
		for _, option := range param.Options {
			if strings.TrimSpace(option.Value) == "" || seen[option.Value] {
				return fmt.Errorf("%s 含空值或重复选项", param.Label)
			}
			seen[option.Value] = true
		}
	}
	for _, duration := range m.Durations {
		seconds, err := strconv.ParseFloat(duration, 64)
		if err != nil || seconds <= 0 || seconds > 86400 {
			return fmt.Errorf("时长须为大于 0 且不超过 86400 的秒数")
		}
	}
	for _, mode := range m.VideoModes {
		info, ok := videoModes[mode]
		if !ok || m.Kind != generation.KindVideo {
			return fmt.Errorf("生成模式 %q 无效", mode)
		}
		if info.min > m.MaxReferenceImages && (m.Capabilities == nil || m.Capabilities.Params.MaxReferenceImages != nil || m.MaxReferenceImages > 0) {
			return fmt.Errorf("%s 需要声明至少 %d 张参考图", info.label, info.min)
		}
		if info.frames {
			if m.Protocol != ComfyUI && !IsAsyncMediaProtocol(m.Protocol) {
				return fmt.Errorf("当前协议尚未实现首尾帧映射，不能声明 %s", info.label)
			}
			if m.Protocol == ComfyUI && (!strings.Contains(m.Workflow, "{{first_frame}}") || !strings.Contains(m.Workflow, "{{last_frame}}")) {
				return fmt.Errorf("首尾帧模式需要工作流声明 {{first_frame}} 和 {{last_frame}} 图片输入")
			}
		}
	}
	for _, combo := range modelParamCombos(m) {
		if len(combo.Params) < 2 || len(combo.Allowed) == 0 {
			return fmt.Errorf("参数组合需声明至少两个参数及允许值")
		}
		for _, row := range combo.Allowed {
			if len(row) != len(combo.Params) {
				return fmt.Errorf("参数组合的值数量不匹配")
			}
			for i, name := range combo.Params {
				spec, ok := byName[name]
				if !ok || !slices.ContainsFunc(spec.Options, func(o generation.ParamOption) bool { return o.Value == row[i] }) {
					return fmt.Errorf("参数组合 %s 的 %s 未在模型选项中声明", name, row[i])
				}
			}
		}
	}
	if m.Protocol == ComfyUI {
		if len(m.Durations) > 0 && !strings.Contains(m.Workflow, "{{duration}}") && (!strings.Contains(m.Workflow, "{{length}}") || m.FrameGrid == nil) {
			return fmt.Errorf("声明时长需绑定 {{duration}}，或同时绑定 {{length}} 和 frameGrid")
		}
		resolutions, ratios := modelPixelOptions(m)
		if len(resolutions) > 0 || len(ratios) > 0 {
			if len(m.Pixels) == 0 || !strings.Contains(m.Workflow, "{{width}}") || !strings.Contains(m.Workflow, "{{height}}") {
				return fmt.Errorf("声明分辨率和比例需同时绑定 pixels、{{width}}、{{height}}")
			}
			for _, resolution := range resolutions {
				if len(m.Pixels[resolution]) == 0 {
					return fmt.Errorf("分辨率 %s 缺少像素映射", resolution)
				}
			}
		}
	}
	for _, name := range capabilityParams(m).RequiredParams {
		if name == paramDurationEnabled || name == paramAudioEnabled {
			return fmt.Errorf("%s 是平台开关，不能声明为必填参数", name)
		}
		if _, ok := byName[name]; !ok {
			return fmt.Errorf("必填参数 %s 未在模型能力中声明", name)
		}
	}
	if audio := capabilityParams(m).Audio; audio != nil && audio.Supported && strings.TrimSpace(m.wire().AudioField) == "" {
		return fmt.Errorf("声明音频开关需同时声明 wire.audioField，否则无法确认上游字段名")
	}
	if durationRange := capabilityParams(m).DurationRange; durationRange != nil {
		if durationRange.Min <= 0 || durationRange.Max < durationRange.Min || durationRange.Step < 0 {
			return fmt.Errorf("时长范围需满足 0 < min <= max，且 step 不能为负")
		}
	}
	return nil
}

// Optional parameters the user can switch off. The switch is a platform
// concept, not an upstream field: when it is off the parameter is absent from
// the request, which is deliberately different from sending a falsy value.
const (
	paramDurationEnabled = "durationEnabled"
	paramAudioEnabled    = "audioEnabled"
)

// optionalParamSwitches ties each switch to the route param it controls.
var optionalParamSwitches = []struct {
	control string
	target  string
	label   string
}{
	{paramDurationEnabled, "duration", "时长"},
	{paramAudioEnabled, "generateAudio", "音频"},
}

// prepareModelRequest supplies declared defaults and validates the same schema the
// UI reads. It runs before any upload or generation request is sent.
func prepareModelRequest(d Definition, m Model, request generation.Request) (generation.Request, error) {
	m = d.NormalizeModel(m)
	route := d.Route(m)
	caps := capabilityParams(m)
	disabled := map[string]bool{}
	for _, item := range optionalParamSwitches {
		enabled, present := adapterutil.BoolValue(request.Params[item.control])
		if !present || enabled {
			continue
		}
		// A required param cannot be switched off: silently dropping it would
		// let the upstream reject the request with a much vaguer message.
		if requiredParam(m, item.target) {
			return request, fmt.Errorf("%s是本模型的必填参数，不能关闭", item.label)
		}
		disabled[item.target] = true
	}
	if caps.Audio != nil && !caps.Audio.Supported {
		if _, ok := request.Params["generateAudio"]; ok {
			return request, fmt.Errorf("模型未声明音频开关，不能传音频参数")
		}
	}
	params := map[string]any{}
	for _, spec := range route.Params {
		// generateAudio is never defaulted into the request: "not sent" and
		// "explicitly off" are different upstream states, so the flag only
		// travels when the user actually toggled it. A required param is never
		// defaulted either — filling in 5 秒 behind the user's back is exactly
		// the kind of invented value this contract forbids.
		if spec.Default == nil || spec.Required || disabled[spec.Name] || spec.Name == "generateAudio" {
			continue
		}
		params[spec.Name] = spec.Default
	}
	for name, value := range request.Params {
		params[name] = value
	}
	for _, item := range optionalParamSwitches {
		delete(params, item.control)
	}
	for name := range disabled {
		delete(params, name)
	}
	for _, spec := range route.Params {
		if !spec.Required {
			continue
		}
		if value, ok := params[spec.Name]; !ok || value == nil || value == "" {
			return request, fmt.Errorf("请先设置%s，该模型的接口要求必填", spec.Label)
		}
	}
	if len(m.VideoModes) > 0 {
		mode := adapterutil.ParamString(request.Params, "videoMode")
		references, err := generation.NormalizeReferences(request)
		if err != nil {
			return request, err
		}
		count := 0
		for _, reference := range references {
			if reference.Kind == generation.KindImage {
				count++
			}
		}
		if mode == "" {
			for _, candidate := range m.VideoModes {
				info := videoModes[candidate]
				if count >= info.min && count <= info.max {
					mode = candidate
					break
				}
			}
		}
		info, ok := videoModes[mode]
		if !ok || !slices.Contains(m.VideoModes, mode) {
			return request, fmt.Errorf("模型未声明当前生成模式")
		}
		if count < info.min || count > info.max {
			return request, fmt.Errorf("%s需要 %d 至 %d 张图片", info.label, info.min, info.max)
		}
		params["videoMode"] = mode
	}
	normalized, err := generation.NormalizeRouteParams(route, params)
	if err != nil {
		return request, err
	}
	request.Params = normalized
	return request, nil
}
