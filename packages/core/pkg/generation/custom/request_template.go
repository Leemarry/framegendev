package custom

import (
	"fmt"
	"strings"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

func applyRequestTemplate(payload map[string]any, request generation.Request, template *RequestTemplate, model Model) error {
	if template == nil {
		return nil
	}
	refs, err := generation.NormalizeReferences(request)
	if err != nil {
		return err
	}
	items := make([]any, 0, len(template.Items)+len(refs))
	for _, item := range template.Items {
		switch item.Source {
		case "prompt":
			object := map[string]any{"type": renderTemplate(item.Type, "", request.Prompt, generation.ReferenceMedia{}, 0)}
			if err := setField(object, fieldOr(item.TextField, "text"), request.Prompt); err != nil {
				return err
			}
			items = append(items, object)
		case "references":
			for index, reference := range refs {
				if item.Kind != "" && item.Kind != string(reference.Kind) {
					continue
				}
				if item.Role != "" && !strings.Contains(item.Role, "{") && item.Role != string(reference.Role) {
					continue
				}
				object := map[string]any{
					"type": renderTemplate(item.Type, reference.ReferenceName, "", reference, index),
				}
				value := reference.URL
				if value == "" && reference.Base64 == "" {
					return fmt.Errorf("参考素材缺少可发送内容")
				}
				if item.URLField != "" {
					if err := setField(object, item.URLField, value); err != nil {
						return err
					}
				} else if item.Base64Field == "" {
					if err := setField(object, "url", value); err != nil {
						return err
					}
				}
				if item.Base64Field != "" {
					if err := setField(object, item.Base64Field, reference.Base64); err != nil {
						return err
					}
				}
				if item.MIMEField != "" {
					if err := setField(object, item.MIMEField, reference.MIMEType); err != nil {
						return err
					}
				}
				if item.RoleField != "" {
					role := item.Role
					if model.wire().ReferenceRoleSource == "mentionName" {
						if _, err := referenceRoleFor(model, reference, index); err != nil {
							return err
						}
					}
					if role == "" {
						mapped, err := referenceRoleFor(model, reference, index)
						if err != nil {
							return err
						}
						role = mapped
					}
					if err := setField(object, item.RoleField, renderTemplate(role, reference.ReferenceName, "", reference, index)); err != nil {
						return err
					}
				}
				items = append(items, object)
			}
		default:
			return fmt.Errorf("不支持的 requestTemplate source")
		}
	}
	return setField(payload, template.ContentField, items)
}

func renderTemplate(template, name, prompt string, reference generation.ReferenceMedia, index int) string {
	value := strings.ReplaceAll(template, "{name}", strings.TrimSpace(name))
	value = strings.ReplaceAll(value, "{prompt}", prompt)
	value = strings.ReplaceAll(value, "{url}", reference.URL)
	value = strings.ReplaceAll(value, "{base64}", reference.Base64)
	value = strings.ReplaceAll(value, "{mimeType}", reference.MIMEType)
	value = strings.ReplaceAll(value, "{kind}", string(reference.Kind))
	value = strings.ReplaceAll(value, "{role}", string(reference.Role))
	value = strings.ReplaceAll(value, "{index}", fmt.Sprint(index+1))
	return value
}
