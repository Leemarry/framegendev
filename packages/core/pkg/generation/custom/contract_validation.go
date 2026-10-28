package custom

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

var fieldPath = regexp.MustCompile(`^[a-zA-Z0-9_$-]+(?:\.[a-zA-Z0-9_$*-]+)*$`)
var headerName = regexp.MustCompile(`^[A-Za-z0-9!#$%&'*+.^_|~-]+$`)

func (d Definition) validateDeclaration() error {
	fail := func(message string) error { return fmt.Errorf("%w: %s", ErrInvalid, message) }
	if d.Auth != nil {
		if d.Auth.Type == "header" && (!headerName.MatchString(d.Auth.Header) || strings.EqualFold(d.Auth.Header, "Host")) {
			return fail("认证请求头无效")
		}
		if strings.ContainsAny(d.Auth.Prefix, "\r\n") {
			return fail("认证前缀不能换行")
		}
	}
	for _, group := range d.ProtocolGroups {
		if !supportedAdapter(group.Adapter) {
			return fail("不支持的协议组 adapter")
		}
		if err := validateScript(group.Script); err != nil {
			return fail(err.Error())
		}
		if group.Script != nil && group.Adapter != ScriptedHTTP {
			return fail("script 只能用于 scripted-http-v1")
		}
		for _, w := range []*Wire{group.RequestOverride, group.ResultOverride} {
			if err := validateWire(w); err != nil {
				return fail(err.Error())
			}
		}
	}
	for _, m := range d.Models {
		if m.RouteID != "" && !validRouteID(m.RouteID, d.ProviderID()) {
			return fail("模型路由 ID 与供应商不匹配")
		}
		if m.ProtocolGroup != "" {
			if _, ok := d.ProtocolGroups[m.ProtocolGroup]; !ok {
				if _, ok = DefaultProtocolGroups()[m.ProtocolGroup]; !ok {
					return fail("模型引用了不存在的协议组")
				}
			}
		}
		if m.ProtocolOverride != "" && !supportedAdapter(m.ProtocolOverride) {
			return fail("不支持的模型协议覆盖")
		}
		if err := validateScript(m.Script); err != nil {
			return fail(err.Error())
		}
		resolved := d.NormalizeModel(m)
		if resolved.Protocol == ScriptedHTTP && resolved.Script == nil {
			return fail("scripted-http-v1 模型必须声明 script")
		}
		if resolved.Script != nil && resolved.Protocol != ScriptedHTTP {
			return fail("script 只能用于 scripted-http-v1")
		}
		for _, w := range []*Wire{m.Wire, m.RequestOverride, m.ResultOverride} {
			if err := validateWire(w); err != nil {
				return fail(err.Error())
			}
		}
		for _, path := range []string{m.SubmitPath, m.PollPath, m.ContentPath} {
			if err := validateEndpoint(path); err != nil {
				return fail(err.Error())
			}
		}
		if caps := m.Capabilities; caps != nil {
			for _, kind := range caps.Input {
				if !validModality(kind) {
					return fail("模型输入模态无效")
				}
			}
			for _, kind := range caps.Output {
				if !validModality(string(kind)) {
					return fail("模型输出模态无效")
				}
			}
			if limit := caps.Params.MaxReferenceImages; limit != nil && (*limit < 0 || *limit > 30) {
				return fail("参考图片上限必须在 0 到 30 之间")
			}
		}
	}
	return nil
}

func validModality(kind string) bool {
	return kind == "text" || kind == "image" || kind == "video" || kind == "audio" || kind == "unknown"
}

func supportedAdapter(adapter string) bool {
	switch adapter {
	case "openai-chat", "async-media", Chat, Responses, Anthropic, Images, Videos, OpenAIVideos, Audios, ScriptedHTTP, ComfyUI:
		return true
	}
	return false
}

func validateScript(script *ScriptConfig) error {
	if script == nil {
		return nil
	}
	if script.Version != 1 || strings.TrimSpace(script.Source) == "" || len(script.Source) > 128<<10 {
		return fmt.Errorf("script version 须为 1，source 不得为空且不能超过 128 KiB")
	}
	return nil
}

func validateEndpoint(path string) error {
	if path == "" {
		return nil
	}
	if !strings.HasPrefix(path, "/") {
		return fmt.Errorf("接口路径需以 / 开头")
	}
	if strings.ContainsAny(path, " \r\n\t") {
		return fmt.Errorf("接口路径不能包含空白字符")
	}
	parsed, err := url.Parse(path)
	if err != nil || !strings.HasPrefix(path, "/") || strings.HasPrefix(path, "//") || strings.ContainsAny(path, " \\\r\n\t#") || parsed.Host != "" || strings.Contains(parsed.Path, "..") {
		return fmt.Errorf("接口路径必须是相对 API 根地址的 /path")
	}
	return nil
}

func validateWire(w *Wire) error {
	if w == nil {
		return nil
	}
	if w.ReferenceShape != "" && w.ReferenceShape != "array" && w.ReferenceShape != "single" {
		return fmt.Errorf("referenceShape 仅支持 array 或 single")
	}
	for _, path := range []string{w.SubmitPath, w.PollPath, w.ContentPath} {
		if err := validateEndpoint(path); err != nil {
			return err
		}
	}
	paths := []string{w.ModelField, w.PromptField, w.DurationField, w.SizeField, w.RatioField, w.ResolutionField, w.QualityField, w.AudioField, w.ReferenceField, w.ImagesField, w.VideosField, w.AudiosField, w.FirstFrameField, w.LastFrameField, w.ModeField, w.ImageWithRolesField, w.RoleKey, w.URLKey}
	if w.ReferenceRoleSource != "" && w.ReferenceRoleSource != "declared" && w.ReferenceRoleSource != "mentionName" && w.ReferenceRoleSource != "index" {
		return fmt.Errorf("referenceRoleSource 仅支持 declared、mentionName 或 index")
	}
	if strings.ContainsAny(w.ReferenceRoleTemplate, "\r\n") {
		return fmt.Errorf("referenceRoleTemplate 不能包含换行")
	}
	if template := w.RequestTemplate; template != nil {
		if template.ContentField == "" || !fieldPath.MatchString(template.ContentField) {
			return fmt.Errorf("requestTemplate.contentField 须为点分路径")
		}
		if len(template.Items) == 0 || len(template.Items) > 32 {
			return fmt.Errorf("requestTemplate.items 不能为空且最多 32 项")
		}
		for _, item := range template.Items {
			if item.Source != "prompt" && item.Source != "references" {
				return fmt.Errorf("requestTemplate.source 仅支持 prompt 或 references")
			}
			if strings.TrimSpace(item.Type) == "" || strings.ContainsAny(item.Type, "\r\n") {
				return fmt.Errorf("requestTemplate.type 无效")
			}
			for _, path := range []string{item.TextField, item.URLField, item.Base64Field, item.MIMEField, item.RoleField} {
				if path != "" && !fieldPath.MatchString(path) {
					return fmt.Errorf("requestTemplate 字段须为点分路径")
				}
			}
			if item.Kind != "" && !validModality(item.Kind) {
				return fmt.Errorf("requestTemplate.kind 无效")
			}
		}
	}
	paths = append(paths, w.TaskIDPaths...)
	paths = append(paths, w.ResultPaths...)
	paths = append(paths, w.Base64Paths...)
	paths = append(paths, w.MIMEPaths...)
	paths = append(paths, w.StatusKeys...)
	for _, path := range paths {
		if path == "" {
			continue
		}
		if !fieldPath.MatchString(path) {
			return fmt.Errorf("字段映射须为点分路径")
		}
		for _, segment := range strings.Split(path, ".") {
			if segment == "__proto__" || segment == "constructor" || segment == "prototype" {
				return fmt.Errorf("字段映射包含保留名称")
			}
		}
	}
	for _, value := range w.StatusValues {
		switch value {
		case "submitted", "running", "completed", "failed":
		default:
			return fmt.Errorf("状态映射目标无效")
		}
	}
	return nil
}

// 视频时长的平台默认区间：上游没声明可选时长时才使用，声明了以声明为准。
const (
	platformVideoDurationMin  = 3.0
	platformVideoDurationMax  = 30.0
	platformVideoDurationStep = 1.0
	platformVideoDurationSeed = 5.0
)

// suggestedParamValues 返回平台默认选项，只有上游没声明可用值时才用得到；
// 声明了就一律以声明为准。视频时长不走这里——它用上面的区间，不再给离散秒数。
func suggestedParamValues(kind generation.Kind, name string) []string {
	switch name {
	case "size":
		if kind == generation.KindImage {
			return []string{"1K", "2K"}
		}
	case "aspectRatio":
		return []string{"16:9", "9:16", "1:1"}
	case "resolution":
		if kind == generation.KindVideo {
			return []string{"480p", "720p", "1080p", "4k"}
		}
		return []string{"480p", "720p"}
	case "quality":
		return []string{"standard", "high"}
	}
	return nil
}
