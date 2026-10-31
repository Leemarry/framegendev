package model

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestNormalizeDocumentCategoryValueMapsLegacySourceMaterial(t *testing.T) {
	if got := NormalizeDocumentCategoryValue(" source-material "); got != ReferenceDocumentCategory {
		t.Fatalf("NormalizeDocumentCategoryValue returned %q, want %q", got, ReferenceDocumentCategory)
	}
	if err := ValidateDocumentCategory("source-material"); err != nil {
		t.Fatalf("ValidateDocumentCategory rejected legacy category: %v", err)
	}
}

func TestTimelineTrackRecordPreservesCaptionStyle(t *testing.T) {
	raw := []byte(`{"id":"caption-track","type":"caption","label":"字幕","captionStyle":{"fontSize":42,"color":"#ffffff"},"clips":[]}`)
	var track TimelineTrackRecord
	if err := json.Unmarshal(raw, &track); err != nil {
		t.Fatalf("unmarshal track: %v", err)
	}
	if track.CaptionStyle == nil || track.CaptionStyle.FontSize != 42 {
		t.Fatalf("captionStyle = %#v, want fontSize 42", track.CaptionStyle)
	}
	encoded, err := json.Marshal(track)
	if err != nil {
		t.Fatalf("marshal track: %v", err)
	}
	if !strings.Contains(string(encoded), `"captionStyle"`) {
		t.Fatalf("marshaled track lost captionStyle: %s", encoded)
	}
}

func TestTimelineClipEditRecordPreservesColorAdjustment(t *testing.T) {
	raw := []byte(`{"id":"clip","title":"clip","start":0,"end":1,"content":"","status":"ready","edit":{"sourceIn":0,"speed":1,"volume":1,"x":0,"y":0,"scale":1,"rotation":0,"opacity":1,"brightness":0.8,"contrast":1.2,"saturation":0.5,"temperature":1.2}}`)
	var clip TimelineClipRecord
	if err := json.Unmarshal(raw, &clip); err != nil {
		t.Fatalf("unmarshal clip: %v", err)
	}
	if clip.Edit == nil || clip.Edit.Brightness != 0.8 || clip.Edit.Contrast != 1.2 || clip.Edit.Saturation != 0.5 || clip.Edit.Temperature != 1.2 {
		t.Fatalf("edit = %#v, want color adjustment preserved", clip.Edit)
	}
	encoded, err := json.Marshal(clip)
	if err != nil {
		t.Fatalf("marshal clip: %v", err)
	}
	for _, want := range []string{`"brightness":0.8`, `"contrast":1.2`, `"saturation":0.5`, `"temperature":1.2`} {
		if !strings.Contains(string(encoded), want) {
			t.Fatalf("marshaled clip lost %s: %s", want, encoded)
		}
	}
}
