package selection

import "testing"

func TestGenerationSettingsKeepsConfirmedProjectStyle(t *testing.T) {
	value := sampleImageGenerationSettingsValue()
	value["projectStyle"] = map[string]any{"mode": "version", "version": "v1", "useReference": true}
	result, err := validateGenerationSettingsValue(FormField{ID: "generation", Kind: "image"}, value)
	if err != nil {
		t.Fatal(err)
	}
	style := result.(map[string]any)["projectStyle"].(map[string]any)
	if style["mode"] != "version" || style["version"] != "v1" || style["useReference"] != true {
		t.Fatalf("style = %#v", style)
	}
	value["projectStyle"] = map[string]any{"mode": "version"}
	if _, err := validateGenerationSettingsValue(FormField{ID: "generation", Kind: "image"}, value); err == nil {
		t.Fatal("missing version accepted")
	}
}
