package jianyingdraft

import (
	"encoding/json"
	"testing"
)

func TestBuildContentJSONWritesVolumeFadeKeyframes(t *testing.T) {
	dir := t.TempDir()
	video := writeTestFile(t, dir, "fade.mp4")
	draft := NewDraft(DraftOptions{
		Name:   "fade",
		Width:  1920,
		Height: 1080,
		FPS:    30,
		MetadataReader: fakeMetadataReader{metadata: map[string]VideoMetadata{
			video: {Duration: 5_000_000, Width: 1920, Height: 1080},
		}},
	})
	volume := .8
	if err := draft.AddShots([]Shot{{
		Path:    video,
		Volume:  &volume,
		FadeIn:  1_000_000,
		FadeOut: 500_000,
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
					PropertyType string `json:"property_type"`
					KeyframeList []struct {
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
	if len(keyframes) != 1 || keyframes[0].PropertyType != "KFTypeVolume" {
		t.Fatalf("common keyframes = %#v, want one volume list", keyframes)
	}
	wantTimes := []int64{0, 1_000_000, 4_500_000, 5_000_000}
	wantValues := []float64{0, .8, .8, 0}
	if len(keyframes[0].KeyframeList) != len(wantTimes) {
		t.Fatalf("volume keyframes = %#v", keyframes[0].KeyframeList)
	}
	for index, keyframe := range keyframes[0].KeyframeList {
		if keyframe.TimeOffset != wantTimes[index] || len(keyframe.Values) != 1 || keyframe.Values[0] != wantValues[index] {
			t.Fatalf("volume keyframe %d = %#v, want %d/%v", index, keyframe, wantTimes[index], wantValues[index])
		}
	}
}

func TestAddShotsRejectsFadesLongerThanShot(t *testing.T) {
	dir := t.TempDir()
	video := writeTestFile(t, dir, "invalid-fade.mp4")
	draft := NewDraft(DraftOptions{
		Name:   "invalid-fade",
		Width:  1920,
		Height: 1080,
		FPS:    30,
		MetadataReader: fakeMetadataReader{metadata: map[string]VideoMetadata{
			video: {Duration: 5_000_000, Width: 1920, Height: 1080},
		}},
	})
	if err := draft.AddShots([]Shot{{
		Path:    video,
		FadeIn:  4_000_000,
		FadeOut: 2_000_000,
	}}); err == nil {
		t.Fatal("fades longer than the shot were accepted")
	}
}
