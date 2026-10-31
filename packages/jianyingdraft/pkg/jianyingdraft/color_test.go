package jianyingdraft

import (
	"encoding/json"
	"testing"
)

func TestBuildContentJSONWritesColorKeyframes(t *testing.T) {
	dir := t.TempDir()
	video := writeTestFile(t, dir, "color.mp4")
	draft := NewDraft(DraftOptions{
		Name:   "color",
		Width:  1920,
		Height: 1080,
		FPS:    30,
		MetadataReader: fakeMetadataReader{metadata: map[string]VideoMetadata{
			video: {Duration: 5_000_000, Width: 1920, Height: 1080},
		}},
	})
	if err := draft.AddShots([]Shot{{
		Path:  video,
		Color: &ColorAdjust{Brightness: .4, Contrast: -.2, Saturation: .2, Temperature: .3},
	}}); err != nil {
		t.Fatalf("AddShots() error = %v", err)
	}

	raw, _, err := draft.buildContentJSON(nil)
	if err != nil {
		t.Fatalf("buildContentJSON() error = %v", err)
	}
	var content struct {
		Tracks []struct {
			Segments []struct {
				CommonKeyframes []struct {
					ID           string `json:"id"`
					PropertyType string `json:"property_type"`
					KeyframeList []struct {
						ID         string    `json:"id"`
						TimeOffset int64     `json:"time_offset"`
						Values     []float64 `json:"values"`
					} `json:"keyframe_list"`
				} `json:"common_keyframes"`
			} `json:"segments"`
		} `json:"tracks"`
	}
	if err := json.Unmarshal(raw, &content); err != nil {
		t.Fatalf("unmarshal content: %v", err)
	}
	keyframes := content.Tracks[0].Segments[0].CommonKeyframes
	if len(keyframes) != 4 {
		t.Fatalf("common keyframes = %#v, want brightness/contrast/saturation/temperature lists", keyframes)
	}
	want := []struct {
		property string
		value    float64
	}{
		{"KFTypeBrightness", .4},
		{"KFTypeContrast", -.2},
		{"KFTypeSaturation", .2},
		{"KFTypeTemperature", .3},
	}
	for index, expected := range want {
		list := keyframes[index]
		if list.PropertyType != expected.property || len(list.KeyframeList) != 2 {
			t.Fatalf("keyframe list %d = %#v", index, list)
		}
		if list.KeyframeList[0].TimeOffset != 0 || list.KeyframeList[1].TimeOffset != 5_000_000 {
			t.Fatalf("keyframe times %d = %#v", index, list.KeyframeList)
		}
		if len(list.KeyframeList[0].Values) != 1 || list.KeyframeList[0].Values[0] != expected.value {
			t.Fatalf("keyframe value %d = %#v, want %v", index, list.KeyframeList[0].Values, expected.value)
		}
		if !isPyJianYingDraftID(list.ID) || !isPyJianYingDraftID(list.KeyframeList[0].ID) {
			t.Fatalf("keyframe ids %d = %q/%q, want 32-char hex ids", index, list.ID, list.KeyframeList[0].ID)
		}
	}
}

func TestAddShotsRejectsOutOfRangeColorAdjustment(t *testing.T) {
	dir := t.TempDir()
	video := writeTestFile(t, dir, "invalid-color.mp4")
	draft := NewDraft(DraftOptions{
		Name:   "invalid-color",
		Width:  1920,
		Height: 1080,
		FPS:    30,
		MetadataReader: fakeMetadataReader{metadata: map[string]VideoMetadata{
			video: {Duration: 5_000_000, Width: 1920, Height: 1080},
		}},
	})
	if err := draft.AddShots([]Shot{{
		Path:  video,
		Color: &ColorAdjust{Brightness: 1.2},
	}}); err == nil {
		t.Fatal("out-of-range brightness was accepted")
	}
}
