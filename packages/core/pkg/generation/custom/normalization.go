package custom

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"slices"
	"strings"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

// DefaultProtocolGroups describes protocol families, never individual vendors.
func DefaultProtocolGroups() map[string]ProtocolGroup {
	return map[string]ProtocolGroup{
		"text": {Adapter: "openai-chat"}, "image": {Adapter: Images},
		"video": {Adapter: "async-media"}, "audio": {Adapter: "async-media"},
	}
}

func runtimeProtocol(adapter string, kind generation.Kind) string {
	switch adapter {
	case "openai-chat":
		return Chat
	case "async-media":
		if kind == generation.KindAudio {
			return Audios
		}
		return Videos
	default:
		return adapter
	}
}

func (d Definition) normalizeModel(model Model) Model {
	if d.SchemaVersion == 2 && model.Capabilities == nil {
		kind := model.Kind
		if kind == "" {
			kind = generation.Kind(model.ProtocolGroup)
			if !validModality(string(kind)) {
				switch model.Protocol {
				case Chat, Responses, Anthropic, "openai-chat":
					kind = generation.KindText
				case Images:
					kind = generation.KindImage
				case Videos, OpenAIVideos:
					kind = generation.KindVideo
				case Audios:
					kind = generation.KindAudio
				default:
					kind = "unknown"
				}
			}
		}
		model.Capabilities = &Capabilities{Output: []generation.Kind{kind}, Unknown: true}
	}
	if caps := model.Capabilities; caps != nil {
		if len(caps.Output) > 0 && !slices.Contains(caps.Output, model.Kind) {
			model.Kind = caps.Output[0]
		}
		unknownOps := caps.Unknown || len(caps.Operations) == 0
		model.Generation = model.Kind != generation.KindText && (unknownOps || containsString(caps.Operations, "generate"))
		model.Editing = model.Kind == generation.KindImage && (unknownOps || len(caps.Input) == 0 || containsString(caps.Input, "image") || containsString(caps.Operations, "edit") || containsString(caps.Operations, "reference"))
		model.Vision = model.Kind == generation.KindText && (caps.Unknown || len(caps.Input) == 0 || containsString(caps.Input, "image"))
		model.Durations = firstNonEmptySlice(caps.Params.Durations, model.Durations)
		model.Ratios = firstNonEmptySlice(caps.Params.Ratios, model.Ratios)
		model.Resolutions = firstNonEmptySlice(caps.Params.Resolutions, model.Resolutions)
		model.Qualities = firstNonEmptySlice(caps.Params.Qualities, model.Qualities)
		model.Sizes = firstNonEmptySlice(caps.Params.Sizes, model.Sizes)
		if caps.Params.MaxReferenceImages != nil {
			model.MaxReferenceImages = *caps.Params.MaxReferenceImages
		}
	}
	if model.Name == "" && d.SchemaVersion == 2 {
		model.Name = model.ID
	}
	groupName := model.ProtocolGroup
	if groupName == "" {
		groupName = string(model.Kind)
	}
	group, ok := d.ProtocolGroups[groupName]
	if !ok {
		group = DefaultProtocolGroups()[groupName]
	}
	adapter := model.Protocol
	if model.ProtocolOverride != "" {
		adapter = model.ProtocolOverride
	} else if model.ProtocolGroup != "" || adapter == "" && d.SchemaVersion == 2 {
		adapter = group.Adapter
	}
	if adapter == "" && d.SchemaVersion == 2 && model.Kind != "unknown" {
		adapter = protocolForKind(model.Kind)
	}
	model.Protocol = runtimeProtocol(adapter, model.Kind)
	if model.Script == nil && group.Script != nil {
		model.Script = group.Script
	}
	model.Wire = mergeWire(model.Wire, group.RequestOverride, group.ResultOverride, model.RequestOverride, model.ResultOverride)
	if model.Wire != nil {
		w := model.Wire
		model.SubmitPath = fieldOr(w.SubmitPath, model.SubmitPath)
		model.PollPath = fieldOr(w.PollPath, model.PollPath)
		model.ContentPath = fieldOr(w.ContentPath, model.ContentPath)
	}
	return model
}

// mergeWire merges declarations by individual field. Maps inherit keys while
// explicit slices replace the inherited lookup order.
func mergeWire(layers ...*Wire) *Wire {
	merged := map[string]any{}
	for _, layer := range layers {
		if layer == nil {
			continue
		}
		raw, _ := json.Marshal(layer)
		var fields map[string]any
		decoder := json.NewDecoder(bytes.NewReader(raw))
		decoder.UseNumber()
		_ = decoder.Decode(&fields)
		for key, value := range fields {
			if next, ok := value.(map[string]any); ok {
				old, _ := merged[key].(map[string]any)
				if old == nil {
					old = map[string]any{}
				}
				for k, v := range next {
					old[k] = v
				}
				merged[key] = old
			} else {
				merged[key] = value
			}
		}
	}
	if len(merged) == 0 {
		return nil
	}
	raw, _ := json.Marshal(merged)
	var result Wire
	_ = json.Unmarshal(raw, &result)
	return &result
}

// Migrate adds a v2 compatibility view without discarding legacy or unknown
// fields. Existing route identities are recorded before protocol projection.
func (d Definition) Migrate() Definition {
	previous := d
	if d.SchemaVersion == 1 {
		d.LegacySchemaVersion = 1
	}
	if d.SchemaVersion == 2 {
		d = d.Normalize()
	}
	d.Models = slices.Clone(d.Models)
	for i, m := range d.Models {
		if m.RouteID == "" {
			m.RouteID = previous.RouteID(m)
		}
		if m.Capabilities == nil {
			input := []string{"text"}
			if m.Kind == generation.KindVideo && m.MaxReferenceImages == 0 {
				// Legacy video definitions did not encode a negative reference
				// capability. Leave the input types unknown instead of claiming
				// that text is the only accepted input.
				input = nil
			}
			if m.Vision || m.Editing || m.MaxReferenceImages > 0 {
				input = append(input, "image")
			}
			operations := []string{"generate"}
			if m.Editing {
				operations = append(operations, "edit")
			}
			if m.MaxReferenceImages > 0 {
				operations = append(operations, "reference")
			}
			maximum := m.MaxReferenceImages
			m.Capabilities = &Capabilities{Input: input, Output: []generation.Kind{m.Kind}, Operations: operations, Params: CapabilityParams{Durations: m.Durations, Ratios: m.Ratios, Resolutions: m.Resolutions, Qualities: m.Qualities, Sizes: m.Sizes, MaxReferenceImages: &maximum}}
			if maximum == 0 && (m.Kind == generation.KindVideo || m.Kind == generation.KindText && m.Vision) {
				m.Capabilities.Params.MaxReferenceImages = nil
			}
		}
		d.Models[i] = m
	}
	d.SchemaVersion = 2
	if d.ProtocolGroups == nil {
		d.ProtocolGroups = DefaultProtocolGroups()
	}
	normalized := d.Normalize()
	for i, model := range normalized.Models {
		declared := previous.Models[i]
		model.Wire = declared.Wire
		model.SubmitPath = declared.SubmitPath
		model.PollPath = declared.PollPath
		model.ContentPath = declared.ContentPath
		if previous.SchemaVersion == 2 && declared.Protocol == "" && model.ProtocolGroup == "" && model.Kind != "unknown" {
			model.ProtocolGroup = string(model.Kind)
		}
		normalized.Models[i] = model
	}
	return normalized
}

// RuntimeModels expands declared output modalities into independently routed
// views. Unknown models remain in the definition but cannot guess a paid route.
func (d Definition) RuntimeModels() []Model {
	var result []Model
	for _, original := range d.Models {
		m := d.NormalizeModel(original)
		outputs := []generation.Kind{m.Kind}
		if m.Capabilities != nil && len(m.Capabilities.Output) > 0 {
			outputs = m.Capabilities.Output
		}
		seen := map[generation.Kind]bool{}
		for _, kind := range outputs {
			if seen[kind] || kind == "" || kind == "unknown" {
				continue
			}
			seen[kind] = true
			view := original
			view.Kind = kind
			view.RouteID = d.RouteID(m)
			if kind != m.Kind {
				view.ProtocolGroup = string(kind)
				view.Protocol = ""
				h := sha256.Sum256([]byte(d.RouteID(m) + "\x00" + string(kind)))
				view.RouteID = d.ProviderID() + "-" + hex.EncodeToString(h[:12])
			}
			result = append(result, d.NormalizeModel(view))
		}
	}
	return result
}

func (m Model) allowsReferences() bool {
	return m.referenceCapability() != "unsupported"
}

func (m Model) referenceCapability() string {
	if caps := m.Capabilities; caps != nil {
		if caps.Unknown {
			return "unknown"
		}
		if containsString(caps.Input, "image") || containsString(caps.Input, "video") || containsString(caps.Input, "audio") {
			if caps.Params.MaxReferenceImages != nil && *caps.Params.MaxReferenceImages == 0 && !containsString(caps.Input, "video") && !containsString(caps.Input, "audio") {
				return "unsupported"
			}
			return "supported"
		}
		if caps.Params.MaxReferenceImages != nil && *caps.Params.MaxReferenceImages > 0 {
			return "supported"
		}
		// An omitted reference declaration is unknown. The model name and a
		// text-only /models response are not enough to prove rejection.
		return "unknown"
	}
	if m.Editing || m.Vision || m.MaxReferenceImages > 0 {
		return "supported"
	}
	// Video/image relays commonly omit the reference declaration. Keep those
	// unknown so the UI can allow ordinary generation but block references with
	// an actionable configuration message instead of silently dropping them.
	// Audio and text have no meaningful visual reference channel by default.
	if m.Kind == generation.KindVideo || m.Kind == generation.KindImage {
		return "unknown"
	}
	return "unsupported"
}

func validRouteID(id, provider string) bool {
	suffix := strings.TrimPrefix(id, provider+"-")
	if suffix == id || len(suffix) != 24 {
		return false
	}
	_, err := hex.DecodeString(suffix)
	return err == nil
}
