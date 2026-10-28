package custom

import (
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

// klingLikeModels is the smallest declaration that mirrors a real upstream:
// discrete durations, an enum audio switch under a nested field, and a required
// duration.
const klingLikeModels = `[{
	"id":"kling-2.6",
	"name":"Kling 2.6",
	"protocolGroup":"video",
	"capabilities":{
		"input":["text"],
		"output":["video"],
		"params":{
			"durations":["5","10"],
			"ratios":["16:9","9:16","1:1"],
			"resolutions":["720p","1080p"],
			"requiredParams":["duration"],
			"audio":{"supported":true,"default":true}
		}
	},
	"requestOverride":{
		"audioField":"settings.audio",
		"audioOnValue":"native",
		"audioOffValue":"off"
	}
}]`

func klingLikeProvider(t *testing.T, models string) *AsyncMediaProvider {
	t.Helper()
	d := decodeV2(t, models)
	if err := d.Validate(); err != nil {
		t.Fatal(err)
	}
	m := d.Normalize().Models[0]
	return &AsyncMediaProvider{Definition: d, Model: m}
}

// klingOptionalDurationModels is the same upstream with an optional duration,
// which is the only shape where the duration switch may be turned off.
const klingOptionalDurationModels = `[{
	"id":"kling-2.6",
	"name":"Kling 2.6",
	"protocolGroup":"video",
	"capabilities":{
		"input":["text"],
		"output":["video"],
		"params":{
			"durations":["5","10"],
			"ratios":["16:9","9:16","1:1"],
			"resolutions":["720p","1080p"],
			"audio":{"supported":true,"default":true}
		}
	},
	"requestOverride":{
		"audioField":"settings.audio",
		"audioOnValue":"native",
		"audioOffValue":"off"
	}
}]`

// TestVideoParamSwitches covers the switch semantics the UI promises: a switch
// that is off removes the parameter, while an explicit audio value always
// travels as the upstream's own vocabulary.
func TestVideoParamSwitches(t *testing.T) {
	cases := []struct {
		name             string
		params           map[string]any
		optionalDuration bool
		wantKey          string
		wantValue        any
		absent           []string
	}{
		{
			name:      "duration enabled sends the value",
			params:    map[string]any{"duration": "10", "durationEnabled": true},
			wantKey:   "duration",
			wantValue: float64(10),
		},
		{
			name:             "duration disabled sends nothing",
			params:           map[string]any{"duration": "10", "durationEnabled": false},
			optionalDuration: true,
			absent:           []string{"duration"},
		},
		{
			name:   "audio untouched sends nothing",
			params: map[string]any{"duration": "5"},
			absent: []string{"settings", "generate_audio", "generateAudio"},
		},
		{
			name:      "audio explicitly off keeps false",
			params:    map[string]any{"duration": "5", "generateAudio": false},
			wantKey:   "settings.audio",
			wantValue: "off",
			absent:    []string{"generate_audio"},
		},
		{
			name:      "audio explicitly on uses the declared on value",
			params:    map[string]any{"duration": "5", "generateAudio": true},
			wantKey:   "settings.audio",
			wantValue: "native",
			absent:    []string{"generate_audio"},
		},
		{
			name:   "audio switch off drops an explicit value",
			params: map[string]any{"duration": "5", "generateAudio": true, "audioEnabled": false},
			absent: []string{"settings", "generate_audio"},
		},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			models := klingLikeModels
			if testCase.optionalDuration {
				models = klingOptionalDurationModels
			}
			provider := klingLikeProvider(t, models)
			payload, err := provider.payload(generation.Request{Prompt: "test", Params: testCase.params})
			if err != nil {
				t.Fatal(err)
			}
			if _, ok := payload["durationEnabled"]; ok {
				t.Fatalf("platform switch leaked into payload: %+v", payload)
			}
			if _, ok := payload["audioEnabled"]; ok {
				t.Fatalf("platform switch leaked into payload: %+v", payload)
			}
			if testCase.wantKey != "" {
				value, ok := nestedValue(payload, testCase.wantKey)
				if !ok || value != testCase.wantValue {
					t.Fatalf("%s = %#v (present %v), want %#v; payload %+v", testCase.wantKey, value, ok, testCase.wantValue, payload)
				}
			}
			for _, key := range testCase.absent {
				if value, ok := nestedValue(payload, key); ok {
					t.Fatalf("%s must be absent, got %#v", key, value)
				}
			}
		})
	}
}

// TestRequiredDurationCannotBeSwitchedOff makes sure a required upstream field is
// reported instead of being silently dropped.
func TestRequiredDurationCannotBeSwitchedOff(t *testing.T) {
	provider := klingLikeProvider(t, klingLikeModels)
	_, err := provider.payload(generation.Request{Prompt: "test", Params: map[string]any{"duration": "10", "durationEnabled": false}})
	if err == nil || !strings.Contains(err.Error(), "必填") {
		t.Fatalf("err = %v, want a required-parameter error", err)
	}
}

// TestMissingRequiredDurationIsReported proves we never invent a default for a
// field the upstream requires.
func TestMissingRequiredDurationIsReported(t *testing.T) {
	provider := klingLikeProvider(t, klingLikeModels)
	_, err := provider.payload(generation.Request{Prompt: "test", Params: map[string]any{"durationEnabled": true}})
	if err == nil {
		t.Fatal("expected an error when a required duration is missing")
	}
}

// TestLegacyModelKeepsGenerateAudioBoolean keeps v1 configs working: without an
// audio dialect the historical generate_audio field is still used, and an
// explicit false is preserved.
func TestLegacyModelKeepsGenerateAudioBoolean(t *testing.T) {
	d := decodeV2(t, `[{"id":"clip","name":"Clip","protocolGroup":"video","capabilities":{"input":["text"],"output":["video"],"params":{"durations":["5"]}}}]`)
	m := d.Normalize().Models[0]
	provider := &AsyncMediaProvider{Definition: d, Model: m}
	payload, err := provider.payload(generation.Request{Prompt: "test", Params: map[string]any{"duration": "5", "generateAudio": false}})
	if err != nil {
		t.Fatal(err)
	}
	if value, ok := payload["generate_audio"]; !ok || value != false {
		t.Fatalf("generate_audio = %#v (present %v), want false; payload %+v", value, ok, payload)
	}
}

// TestAudioDeclarationRequiresWireField rejects configs that would make the
// platform guess a field name.
func TestAudioDeclarationRequiresWireField(t *testing.T) {
	d := decodeV2(t, `[{"id":"clip","name":"Clip","protocolGroup":"video","capabilities":{"input":["text"],"output":["video"],"params":{"durations":["5"],"audio":{"supported":true}}}}]`)
	err := d.Validate()
	if err == nil || !strings.Contains(err.Error(), "audioField") {
		t.Fatalf("err = %v, want an audioField requirement", err)
	}
}

// TestDurationRangeBecomesNumberParam proves a declared range reaches the picker
// as a bounded number instead of an invented select list.
func TestDurationRangeBecomesNumberParam(t *testing.T) {
	d := decodeV2(t, `[{"id":"clip","name":"Clip","protocolGroup":"video","capabilities":{"input":["text"],"output":["video"],"params":{"durationRange":{"min":3,"max":15,"step":1},"requiredParams":["duration"]}}}]`)
	route := d.Route(d.Normalize().Models[0])
	spec := paramByName(route.Params, "duration")
	if spec == nil || spec.Type != "number" || spec.Min == nil || *spec.Min != 3 || spec.Max == nil || *spec.Max != 15 || spec.Step == nil || *spec.Step != 1 {
		t.Fatalf("duration spec = %+v", spec)
	}
	if !spec.Required {
		t.Fatalf("duration must be required: %+v", spec)
	}
}

func nestedValue(payload map[string]any, path string) (any, bool) {
	var current any = payload
	for _, segment := range strings.Split(path, ".") {
		object, ok := current.(map[string]any)
		if !ok {
			return nil, false
		}
		current, ok = object[segment]
		if !ok {
			return nil, false
		}
	}
	return current, true
}

func paramByName(params []generation.ParamSpec, name string) *generation.ParamSpec {
	for i := range params {
		if params[i].Name == name {
			return &params[i]
		}
	}
	return nil
}
