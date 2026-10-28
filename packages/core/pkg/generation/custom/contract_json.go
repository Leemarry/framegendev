package custom

import (
	"bytes"
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
)

// UnmarshalJSON preserves extension metadata while rejecting malformed known
// fields. Credentials are deliberately excluded from the definition type.
func (d *Definition) UnmarshalJSON(data []byte) error {
	type plain Definition
	var decoded plain
	data, err := sanitizeJSON(data)
	if err != nil {
		return fmt.Errorf("供应商配置必须是有效 JSON")
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.UseNumber()
	if err := decoder.Decode(&decoded); err != nil {
		return fmt.Errorf("供应商配置字段类型无效")
	}
	extra, err := unknownFields(data, reflect.TypeOf(decoded))
	if err != nil {
		return err
	}
	decoded.Extra = extra
	*d = Definition(decoded)
	return nil
}

// MarshalJSON preserves fields unknown to this version, excluding credentials.
func (d Definition) MarshalJSON() ([]byte, error) {
	type plain Definition
	return marshalExtended(plain(d), d.Extra)
}

// UnmarshalJSON retains upstream extensions instead of rebuilding a model from
// a whitelist, so import/export and future migrations remain lossless.
func (m *Model) UnmarshalJSON(data []byte) error {
	type plain Model
	var decoded plain
	data, err := sanitizeJSON(data)
	if err != nil {
		return fmt.Errorf("模型配置必须是有效 JSON")
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.UseNumber()
	if err := decoder.Decode(&decoded); err != nil {
		return fmt.Errorf("模型配置字段类型无效")
	}
	extra, err := unknownFields(data, reflect.TypeOf(decoded))
	if err != nil {
		return err
	}
	decoded.Extra = extra
	*m = Model(decoded)
	return nil
}

// MarshalJSON emits preserved model extension fields alongside known fields.
func (m Model) MarshalJSON() ([]byte, error) {
	type plain Model
	return marshalExtended(plain(m), m.Extra)
}

func unknownFields(data []byte, typ reflect.Type) (map[string]json.RawMessage, error) {
	var values map[string]json.RawMessage
	if err := json.Unmarshal(data, &values); err != nil {
		return nil, fmt.Errorf("配置需要 JSON 对象")
	}
	for i := 0; i < typ.NumField(); i++ {
		delete(values, strings.Split(typ.Field(i).Tag.Get("json"), ",")[0])
	}
	for key := range values {
		if credentialField(key) {
			delete(values, key)
		}
	}
	return values, nil
}

func marshalExtended(value any, extra map[string]json.RawMessage) ([]byte, error) {
	data, err := json.Marshal(value)
	if err != nil {
		return nil, err
	}
	merged := map[string]json.RawMessage{}
	for key, v := range extra {
		if !credentialField(key) {
			merged[key] = v
		}
	}
	var known map[string]json.RawMessage
	if err := json.Unmarshal(data, &known); err != nil {
		return nil, err
	}
	for key, v := range known {
		merged[key] = v
	}
	encoded, err := json.Marshal(merged)
	if err != nil {
		return nil, err
	}
	return sanitizeJSON(encoded)
}

func credentialField(key string) bool {
	key = strings.ToLower(strings.ReplaceAll(strings.ReplaceAll(key, "_", ""), "-", ""))
	return strings.Contains(key, "apikey") || key == "authorization" || key == "secret" || key == "accesstoken" || key == "password" || key == "clientsecret" || key == "credentials"
}

// SanitizeMetadata retains opaque upstream data without exposing credentials.
// Known keys are redacted from string values, including upstream diagnostics.
func SanitizeMetadata(value any, keys ...string) any {
	switch item := value.(type) {
	case map[string]any:
		result := make(map[string]any, len(item))
		for name, entry := range item {
			if !credentialField(name) {
				result[name] = SanitizeMetadata(entry, keys...)
			}
		}
		return result
	case []any:
		result := make([]any, len(item))
		for i, entry := range item {
			result[i] = SanitizeMetadata(entry, keys...)
		}
		return result
	case string:
		for _, key := range keys {
			if key != "" && key != "$"+"{API_KEY}" {
				item = strings.ReplaceAll(item, key, "[redacted]")
			}
		}
		return item
	default:
		return value
	}
}

func sanitizeJSON(data []byte) ([]byte, error) {
	var value any
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.UseNumber()
	if err := decoder.Decode(&value); err != nil {
		return nil, err
	}
	return json.Marshal(SanitizeMetadata(value))
}

// UnmarshalJSON enforces a closed, declarative mapping vocabulary. Extension
// metadata belongs on the model, not in executable protocol instructions.
func (w *Wire) UnmarshalJSON(data []byte) error {
	type plain Wire
	var decoded plain
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.UseNumber()
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&decoded); err != nil {
		return fmt.Errorf("协议映射仅支持 Schema 声明的字段")
	}
	*w = Wire(decoded)
	return nil
}

// Schema derives JSON Schema from the same structs the runtime decodes.
// Semantic cross-field constraints are enforced by Definition.Validate.
func Schema() map[string]any {
	schema := schemaFor(reflect.TypeOf(Definition{}))
	schema["$schema"] = "https://json-schema.org/draft/2020-12/schema"
	schema["title"] = "Unified provider definition"
	schema["required"] = []string{"schemaVersion", "id", "name", "baseURL", "models"}
	props := schema["properties"].(map[string]any)
	props["schemaVersion"] = map[string]any{"type": "integer", "enum": []int{1, 2}}
	props["apiKey"] = map[string]any{"type": "string", "writeOnly": true, "description": "Import-only credential. Never persisted or returned."}
	props["id"] = map[string]any{"type": "string", "pattern": identifier.String()}
	models := props["models"].(map[string]any)
	models["minItems"] = 1
	models["maxItems"] = 200
	models["items"].(map[string]any)["required"] = []string{"id"}
	return schema
}

func schemaFor(typ reflect.Type) map[string]any {
	if typ.Kind() == reflect.Pointer {
		return map[string]any{"anyOf": []any{schemaFor(typ.Elem()), map[string]any{"type": "null"}}}
	}
	switch typ.Kind() {
	case reflect.String:
		return map[string]any{"type": "string"}
	case reflect.Bool:
		return map[string]any{"type": "boolean"}
	case reflect.Int, reflect.Int64:
		return map[string]any{"type": "integer"}
	case reflect.Float64:
		return map[string]any{"type": "number"}
	case reflect.Slice, reflect.Array:
		return map[string]any{"type": "array", "items": schemaFor(typ.Elem())}
	case reflect.Map:
		return map[string]any{"type": "object", "additionalProperties": schemaFor(typ.Elem())}
	case reflect.Struct:
		properties := map[string]any{}
		for i := 0; i < typ.NumField(); i++ {
			field := typ.Field(i)
			name := strings.Split(field.Tag.Get("json"), ",")[0]
			if name == "-" || name == "" {
				continue
			}
			properties[name] = schemaFor(field.Type)
		}
		open := typ == reflect.TypeOf(Definition{}) || typ == reflect.TypeOf(Model{})
		return map[string]any{"type": "object", "properties": properties, "additionalProperties": open}
	default:
		return map[string]any{}
	}
}
