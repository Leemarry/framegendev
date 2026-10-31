package jianyingdraft

import (
	"encoding/json"
	"path/filepath"
	"strconv"
	"strings"
	"unicode/utf16"
)

func (draft *Draft) appendAudioAndCaptions(content map[string]any, materials map[string]any, paths map[string]string, duration *int64) error {
	tracks := content["tracks"].([]map[string]any)
	speeds := materials["speeds"].([]map[string]any)
	audios := []map[string]any{}
	trackIndexes := map[string][]int{}
	type timeRange struct{ start, end int64 }
	ranges := map[int][]timeRange{}
	for _, audio := range draft.audios {
		materialID, err := randomHexID()
		if err != nil {
			return err
		}
		segmentID, err := randomHexID()
		if err != nil {
			return err
		}
		speedID, err := randomHexID()
		if err != nil {
			return err
		}
		path := audio.path
		if paths[path] != "" {
			path = paths[path]
		}
		audios = append(audios, map[string]any{"id": materialID, "type": "extract_music", "path": path, "name": filepath.Base(path), "duration": audio.metadata.Duration, "music_id": "", "wave_points": []any{}, "category_id": "local", "category_name": "local", "local_material_id": ""})
		speed := speedObject(speedID)
		speed["speed"] = jsonFloat(audio.speed)
		speeds = append(speeds, speed)
		start := int64(0)
		if audio.targetStart != nil {
			start = *audio.targetStart
		}
		segment := segmentObject(segmentID, materialID, speedID, audio.normalizedShot, start)
		segment["clip"] = nil
		index := -1
		for _, candidate := range trackIndexes[audio.track] {
			overlaps := false
			for _, interval := range ranges[candidate] {
				if start < interval.end && start+audio.targetDuration > interval.start {
					overlaps = true
					break
				}
			}
			if !overlaps {
				index = candidate
				break
			}
		}
		if index < 0 {
			trackID, err := randomHexID()
			if err != nil {
				return err
			}
			track := trackObject(trackID, []map[string]any{})
			track["type"] = "audio"
			track["name"] = audio.track
			index = len(tracks)
			trackIndexes[audio.track] = append(trackIndexes[audio.track], index)
			tracks = append(tracks, track)
		}
		tracks[index]["segments"] = append(tracks[index]["segments"].([]map[string]any), segment)
		ranges[index] = append(ranges[index], timeRange{start: start, end: start + audio.targetDuration})
		if end := start + audio.targetDuration; end > *duration {
			*duration = end
		}
	}
	texts, segments := []map[string]any{}, []map[string]any{}
	for _, caption := range draft.captions {
		materialID, err := randomHexID()
		if err != nil {
			return err
		}
		segmentID, err := randomHexID()
		if err != nil {
			return err
		}
		textMaterial, transform, err := captionTextMaterial(materialID, caption)
		if err != nil {
			return err
		}
		texts = append(texts, textMaterial)
		shot := normalizedShot{targetDuration: caption.Duration, duration: caption.Duration, speed: 1, volume: 1, transform: transform}
		segment := segmentObject(segmentID, materialID, "", shot, caption.Start)
		segment["source_timerange"] = nil
		segment["extra_material_refs"] = []string{}
		segment["render_index"] = 14000
		segments = append(segments, segment)
		if end := caption.Start + caption.Duration; end > *duration {
			*duration = end
		}
	}
	if len(segments) > 0 {
		id, err := randomHexID()
		if err != nil {
			return err
		}
		track := trackObject(id, segments)
		track["type"] = "text"
		track["name"] = "字幕"
		tracks = append(tracks, track)
	}
	materials["audios"] = audios
	materials["texts"] = texts
	materials["speeds"] = speeds
	content["tracks"] = tracks
	return nil
}

func captionTextMaterial(materialID string, caption Caption) (map[string]any, Transform, error) {
	style := CaptionStyle{}
	if caption.Style != nil {
		style = *caption.Style
	}
	fontSize := 8.0
	if style.FontSize > 0 {
		fontSize = 8 * float64(style.FontSize) / 38
	}
	if fontSize < 2 {
		fontSize = 2
	} else if fontSize > 24 {
		fontSize = 24
	}
	colorHex, colorRGB := captionColor(style.Color, "#FFFFFF")
	strokeHex, strokeRGB := captionColor(style.StrokeColor, "#000000")
	backgroundHex, _ := captionColor(style.BackgroundColor, "#000000")
	strokeWidth := .08
	if style.StrokeWidth > 0 {
		strokeWidth = .04 * float64(style.StrokeWidth)
	}
	if strokeWidth > .4 {
		strokeWidth = .4
	}
	backgroundAlpha := 0.0
	if style.BackgroundOpacity > 0 {
		backgroundAlpha = float64(style.BackgroundOpacity) / 100
	}
	if backgroundAlpha > 1 {
		backgroundAlpha = 1
	}
	content, err := json.Marshal(map[string]any{
		"text": caption.Text,
		"styles": []map[string]any{{
			"range": []int{0, len(utf16.Encode([]rune(caption.Text)))},
			"size":  fontSize,
			"fill": map[string]any{
				"content": map[string]any{"solid": map[string]any{"color": colorRGB}},
			},
			"strokes": []map[string]any{{
				"width":   strokeWidth,
				"content": map[string]any{"solid": map[string]any{"color": strokeRGB}},
			}},
		}},
	})
	if err != nil {
		return nil, Transform{}, err
	}
	material := map[string]any{
		"id":               materialID,
		"type":             "text",
		"content":          string(content),
		"alignment":        1,
		"font_size":        fontSize,
		"font_path":        "",
		"text_color":       colorHex,
		"text_alpha":       1.0,
		"line_spacing":     .02,
		"letter_spacing":   0,
		"global_alpha":     1.0,
		"background_alpha": backgroundAlpha,
		"background_color": backgroundHex,
		"border_alpha":     1.0,
		"border_color":     strokeHex,
		"border_width":     strokeWidth,
		"check_flag":       7,
		"add_type":         0,
	}
	return material, Transform{Y: captionPositionY(style.Position), Scale: 1, Opacity: 1}, nil
}

func captionColor(value, fallback string) (string, []float64) {
	if hex, rgb, ok := parseCaptionColor(value); ok {
		return hex, rgb
	}
	if hex, rgb, ok := parseCaptionColor(fallback); ok {
		return hex, rgb
	}
	return "#FFFFFF", []float64{1, 1, 1}
}

func parseCaptionColor(value string) (string, []float64, bool) {
	normalized := strings.ToUpper(strings.TrimSpace(value))
	if len(normalized) != 7 || normalized[0] != '#' {
		return "", nil, false
	}
	parsed, err := strconv.ParseUint(normalized[1:], 16, 24)
	if err != nil {
		return "", nil, false
	}
	return normalized, []float64{
		float64(parsed>>16) / 255,
		float64(parsed>>8&0xff) / 255,
		float64(parsed&0xff) / 255,
	}, true
}

func captionPositionY(position string) float64 {
	switch strings.ToLower(strings.TrimSpace(position)) {
	case "top":
		return .8
	case "center":
		return 0
	default:
		return -.8
	}
}
