package custom

import (
	"fmt"
	"strings"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

func (p *AsyncMediaProvider) mapReferences(payload map[string]any, request generation.Request, wire Wire) error {
	refs, err := generation.NormalizeReferences(request)
	if err != nil {
		return err
	}
	if len(refs) == 0 {
		return nil
	}
	if len(request.ReferenceMedia) == 0 {
		mode, _ := request.Params["videoMode"].(string)
		switch mode {
		case "startEndRequired", "endFrameOptional":
			refs[0].Role = generation.ReferenceRoleFirstFrame
			if len(refs) > 1 {
				refs[1].Role = generation.ReferenceRoleLastFrame
			}
		case "startFrameOptional":
			refs[len(refs)-1].Role = generation.ReferenceRoleLastFrame
			if len(refs) > 1 {
				refs[0].Role = generation.ReferenceRoleFirstFrame
			}
		}
	}
	if !p.Model.allowsReferences() {
		return fmt.Errorf("模型未声明参考素材能力")
	}
	images := 0
	for _, ref := range refs {
		if ref.Kind == generation.KindImage {
			images++
		}
	}
	if p.Model.MaxReferenceImages > 0 && images > p.Model.MaxReferenceImages {
		return fmt.Errorf("模型最多 %d 个参考素材", p.Model.MaxReferenceImages)
	}
	if caps := p.Model.Capabilities; images > 0 && caps != nil && caps.Params.MaxReferenceImages != nil && *caps.Params.MaxReferenceImages == 0 {
		return fmt.Errorf("该模型声明不支持参考图片")
	}
	fields := map[string][]string{}
	roles := map[generation.ReferenceRole]bool{}
	indices := map[generation.Kind]int{}
	var roleObjects []map[string]any
	prompt := request.Prompt
	for _, ref := range refs {
		if caps := p.Model.Capabilities; caps != nil && !caps.Unknown && len(caps.Input) > 0 && !containsString(caps.Input, string(ref.Kind)) {
			return fmt.Errorf("该模型声明不支持 %s 参考素材", ref.Kind)
		}
		indices[ref.Kind]++
		field := fieldOr(wire.ImagesField, fieldOr(wire.ReferenceField, "image_urls"))
		switch ref.Kind {
		case generation.KindVideo:
			field = fieldOr(wire.VideosField, "video_urls")
		case generation.KindAudio:
			field = fieldOr(wire.AudiosField, "audio_urls")
		}
		switch ref.Role {
		case generation.ReferenceRoleFirstFrame:
			field = fieldOr(wire.FirstFrameField, "first_frame")
		case generation.ReferenceRoleLastFrame:
			field = fieldOr(wire.LastFrameField, "last_frame")
		}
		if ref.Role != generation.ReferenceRoleReference {
			if roles[ref.Role] {
				return fmt.Errorf("首帧或尾帧只能指定一张图片")
			}
			roles[ref.Role] = true
			if err := setField(payload, field, ref.URL); err != nil {
				return err
			}
		} else {
			if wire.ImageWithRolesField != "" && ref.Kind == generation.KindImage {
				role, err := referenceRoleFor(p.Model, ref, indices[ref.Kind]-1)
				if err != nil {
					return err
				}
				roleObjects = append(roleObjects, map[string]any{
					fieldOr(wire.RoleKey, "role"): role,
					fieldOr(wire.URLKey, "url"):   ref.URL,
				})
			} else {
				fields[field] = append(fields[field], ref.URL)
			}
		}
		if template := wire.PromptReferenceTemplate[string(ref.Kind)]; template != "" {
			if strings.Contains(template, "{name}") && strings.TrimSpace(ref.ReferenceName) == "" {
				return fmt.Errorf("参考素材缺少 @名称，无法绑定提示词中的角色")
			}
			token := strings.ReplaceAll(template, "{index}", fmt.Sprint(indices[ref.Kind]))
			token = strings.ReplaceAll(token, "{role}", string(ref.Role))
			token = strings.ReplaceAll(token, "{name}", strings.TrimSpace(ref.ReferenceName))
			if !strings.Contains(prompt, token) {
				prompt += " " + token
			}
		}
	}
	if len(roleObjects) > 0 {
		if err := setField(payload, wire.ImageWithRolesField, roleObjects); err != nil {
			return err
		}
	}
	for field, values := range fields {
		var value any = values
		if wire.ReferenceShape == "single" {
			if len(values) != 1 {
				return fmt.Errorf("当前参考字段仅接受一个素材")
			}
			value = values[0]
		}
		if err := setField(payload, field, value); err != nil {
			return err
		}
	}
	return setField(payload, fieldOr(wire.PromptField, "prompt"), prompt)
}

// referenceRoleAt 取该模型声明的角色词表第 index 项（顺序即上传顺序）；
// 没声明词表时退回序号角色 image_1、image_2……
func referenceRoleAt(m Model, index int) string {
	declared := capabilityParams(m).ReferenceRoles
	if index >= 0 && index < len(declared) && strings.TrimSpace(declared[index]) != "" {
		return declared[index]
	}
	return fmt.Sprintf("image_%d", index+1)
}

func referenceRoleFor(m Model, reference generation.ReferenceMedia, index int) (string, error) {
	wire := m.wire()
	role := ""
	switch wire.ReferenceRoleSource {
	case "mentionName":
		role = strings.TrimSpace(reference.ReferenceName)
		if role == "" {
			return "", fmt.Errorf("参考图片缺少角色名称")
		}
	case "index":
		role = fmt.Sprintf("image_%d", index+1)
	default:
		role = referenceRoleAt(m, index)
	}
	if template := strings.TrimSpace(wire.ReferenceRoleTemplate); template != "" {
		role = strings.ReplaceAll(template, "{name}", strings.TrimSpace(reference.ReferenceName))
		role = strings.ReplaceAll(role, "{index}", fmt.Sprint(index+1))
		role = strings.ReplaceAll(role, "{kind}", string(reference.Kind))
		role = strings.ReplaceAll(role, "{role}", role)
	}
	if strings.TrimSpace(role) == "" {
		return "", fmt.Errorf("参考图片角色不能为空")
	}
	return role, nil
}

func setField(payload map[string]any, path string, value any) error {
	if !fieldPath.MatchString(path) {
		return fmt.Errorf("字段映射无效")
	}
	segments := strings.Split(path, ".")
	current := payload
	for i, segment := range segments {
		if segment == "__proto__" || segment == "prototype" || segment == "constructor" {
			return fmt.Errorf("字段映射包含保留名称")
		}
		if i == len(segments)-1 {
			current[segment] = value
			return nil
		}
		child, ok := current[segment].(map[string]any)
		if !ok {
			if current[segment] != nil {
				return fmt.Errorf("字段映射路径冲突")
			}
			child = map[string]any{}
			current[segment] = child
		}
		current = child
	}
	return nil
}
