package custom

import "testing"

func TestTemplateDefinitionIsValid(t *testing.T) {
	definition := TemplateDefinition()
	if err := definition.Validate(); err != nil {
		t.Fatalf("template must pass Validate: %v", err)
	}
	if definition.SchemaVersion != 2 || len(definition.Models) != 4 {
		t.Fatalf("template must cover all four modalities: %+v", definition)
	}
	seen := map[string]bool{}
	for _, model := range definition.Normalize().Models {
		seen[string(model.Kind)] = true
		if model.Capabilities == nil {
			t.Fatal("missing unified capabilities")
		}
	}
	for _, kind := range []string{"text", "image", "video", "audio"} {
		if !seen[kind] {
			t.Fatalf("missing %s model", kind)
		}
	}
}
