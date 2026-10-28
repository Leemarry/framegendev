package settings

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/custom"
)

// UnmarshalJSON separates import credentials before decoding the portable definition.
func (input *CustomProviderMutation) UnmarshalJSON(data []byte) error {
	var envelope struct {
		Definition json.RawMessage `json:"definition"`
		Revision   string          `json:"revision"`
		APIKey     *string         `json:"apiKey"`
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&envelope); err != nil {
		return err
	}
	definition, key, err := decodeImportedCustomDefinition(envelope.Definition, envelope.APIKey)
	if err != nil {
		return err
	}
	*input = CustomProviderMutation{Definition: definition, Revision: envelope.Revision, APIKey: key}
	return nil
}

// ParseCustomProviderDefinition removes transient credentials from a portable import.
func ParseCustomProviderDefinition(data []byte) (custom.Definition, error) {
	definition, _, err := decodeImportedCustomDefinition(data, nil)
	return definition, err
}

func decodeImportedCustomDefinition(data []byte, key *string) (custom.Definition, *string, error) {
	var imported map[string]json.RawMessage
	if err := json.Unmarshal(data, &imported); err != nil {
		return custom.Definition{}, nil, err
	}
	importedKey := ""
	if raw, ok := imported["apiKey"]; ok {
		if err := json.Unmarshal(raw, &importedKey); err != nil {
			return custom.Definition{}, nil, fmt.Errorf("%w: API Key 格式无效", custom.ErrInvalid)
		}
	}
	if key == nil && strings.TrimSpace(importedKey) != "" {
		key = &importedKey
	}
	delete(imported, "apiKey")
	safe, err := json.Marshal(imported)
	if err != nil {
		return custom.Definition{}, nil, err
	}
	var definition custom.Definition
	if err := json.Unmarshal(safe, &definition); err != nil {
		return custom.Definition{}, nil, err
	}
	if key != nil {
		definition, err = sanitizeCustomDefinition(definition, strings.TrimSpace(*key), strings.TrimSpace(importedKey))
		if err != nil {
			return custom.Definition{}, nil, err
		}
	}
	if key != nil && customProviderKeyPlaceholder(*key) {
		key = nil
	}
	return definition, key, nil
}

func sanitizeCustomDefinition(definition custom.Definition, keys ...string) (custom.Definition, error) {
	raw, err := json.Marshal(definition)
	if err != nil {
		return custom.Definition{}, err
	}
	var value any
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	if err = decoder.Decode(&value); err != nil {
		return custom.Definition{}, err
	}
	raw, err = json.Marshal(custom.SanitizeMetadata(value, keys...))
	if err != nil {
		return custom.Definition{}, err
	}
	var safe custom.Definition
	if err = json.Unmarshal(raw, &safe); err != nil {
		return custom.Definition{}, err
	}
	return safe, nil
}

func customProviderKeyPlaceholder(key string) bool {
	value := strings.ToLower(strings.TrimSpace(key))
	switch value {
	case "your_api_key", "your-api-key", "your_api_key_here", "your-api-key-here", "replace_me", "replace-with-your-api-key", "sk-...", "${api_key}":
		return true
	}
	return strings.HasPrefix(value, "<") && strings.HasSuffix(value, ">") || value != "" && strings.Trim(value, "*•") == ""
}

// ExportCustomProvider returns the current portable v2 configuration without credentials.
func (service *Settings) ExportCustomProvider(ctx context.Context, id string) (custom.Definition, error) {
	if err := ctx.Err(); err != nil {
		return custom.Definition{}, err
	}
	item, _, err := service.customProviderRecord(id)
	if err != nil {
		return custom.Definition{}, err
	}
	return item.Definition.Migrate(), nil
}

func retainCustomRouteIDs(next *custom.Definition, previous custom.Definition) {
	for index, model := range next.Models {
		var candidates []custom.Model
		for _, old := range previous.Models {
			if old.ID == model.ID {
				candidates = append(candidates, old)
			}
		}
		for _, old := range candidates {
			if len(candidates) == 1 || old.Protocol == model.Protocol && old.ProtocolGroup == model.ProtocolGroup {
				next.Models[index].RouteID = previous.RouteID(old)
				if model.Capabilities != nil {
					for _, kind := range model.Capabilities.Output {
						if kind == old.Kind {
							next.Models[index].Kind = old.Kind
							break
						}
					}
				}
				break
			}
		}
	}
}
