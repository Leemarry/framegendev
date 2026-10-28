package custom

import (
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

func TestScriptProtocolInheritsAndReplacesGroupSource(t *testing.T) {
	d := Definition{
		SchemaVersion: 2, ID: "script-provider", Name: "Script", BaseURL: "https://example.com/v1", Enabled: true,
		ProtocolGroups: map[string]ProtocolGroup{"video": {Adapter: ScriptedHTTP, Script: &ScriptConfig{Version: 1, Source: "function submit() { return {path:'/jobs'} }"}}},
		Models: []Model{
			{ID: "inherited", Name: "Inherited", ProtocolGroup: "video", Capabilities: &Capabilities{Output: []generation.Kind{generation.KindVideo}}},
			{ID: "overridden", Name: "Overridden", ProtocolGroup: "video", Script: &ScriptConfig{Version: 1, Source: "function submit() { return {path:'/tasks'} }"}, Capabilities: &Capabilities{Output: []generation.Kind{generation.KindVideo}}},
		},
	}
	if err := d.Validate(); err != nil {
		t.Fatal(err)
	}
	normalized := d.Normalize()
	if normalized.Models[0].Script.Source != d.ProtocolGroups["video"].Script.Source || normalized.Models[1].Script.Source == normalized.Models[0].Script.Source {
		t.Fatalf("script inheritance broken: %+v", normalized.Models)
	}
}

func TestScriptProtocolRejectsInvalidOrImplicitScript(t *testing.T) {
	d := Definition{SchemaVersion: 2, ID: "script-provider", Name: "Script", BaseURL: "https://example.com/v1", Enabled: true, Models: []Model{{ID: "clip", Name: "Clip", Kind: generation.KindVideo, Protocol: ScriptedHTTP, Capabilities: &Capabilities{Output: []generation.Kind{generation.KindVideo}}}}}
	if err := d.Validate(); err == nil || !strings.Contains(err.Error(), "script") {
		t.Fatalf("missing script accepted: %v", err)
	}
	d.Models[0].Script = &ScriptConfig{Version: 2, Source: "function submit() {}"}
	if err := d.Validate(); err == nil || !strings.Contains(err.Error(), "version") {
		t.Fatalf("invalid version accepted: %v", err)
	}
}

func TestScriptProtocolAcceptsTextAndImageOutputs(t *testing.T) {
	for _, kind := range []generation.Kind{generation.KindText, generation.KindImage} {
		d := Definition{SchemaVersion: 2, ID: "script-provider", Name: "Script", BaseURL: "https://example.com/v1", Enabled: true,
			Models: []Model{{ID: "model", Name: "Model", Kind: kind, Protocol: ScriptedHTTP, Script: &ScriptConfig{Version: 1, Source: "function submit() { return {method:'POST',path:'/generate',body:{}} }"}, Capabilities: &Capabilities{Output: []generation.Kind{kind}}}}}
		if err := d.Validate(); err != nil {
			t.Fatalf("%s script rejected: %v", kind, err)
		}
	}
}
