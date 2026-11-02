package shared

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestWriteProjectManifestPreservesUnknownFields(t *testing.T) {
	path := filepath.Join(t.TempDir(), "project.media.json")
	original := `{"schemaVersion":1,"projectId":"p","name":"old","description":"","createdAt":"date","future":{"value":42},"overview":{"categoryDefaults":{"image":"old"},"futureOverview":[1,2]},"cover":{"assetId":"a","futureCover":true}}`
	if err := os.WriteFile(path, []byte(original), 0o600); err != nil {
		t.Fatal(err)
	}
	manifest, err := ReadProjectManifestFile(path)
	if err != nil {
		t.Fatal(err)
	}
	manifest.Name = "new"
	manifest.Overview.CategoryDefaults = nil
	if err := WriteProjectManifestFile(path, manifest); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var got map[string]json.RawMessage
	if err := json.Unmarshal(data, &got); err != nil {
		t.Fatal(err)
	}
	var overview, cover map[string]json.RawMessage
	if err := json.Unmarshal(got["overview"], &overview); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(got["cover"], &cover); err != nil {
		t.Fatal(err)
	}
	var future map[string]int
	var futureOverview []int
	if err := json.Unmarshal(got["future"], &future); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(overview["futureOverview"], &futureOverview); err != nil {
		t.Fatal(err)
	}
	if future["value"] != 42 || len(futureOverview) != 2 || futureOverview[0] != 1 || futureOverview[1] != 2 || string(cover["futureCover"]) != `true` {
		t.Fatalf("unknown fields lost: %s", data)
	}
	if _, exists := overview["categoryDefaults"]; exists {
		t.Fatalf("category defaults not cleared: %s", data)
	}
}

func TestWriteProjectManifestRejectsMalformedOverviewWithoutWriting(t *testing.T) {
	path := filepath.Join(t.TempDir(), "project.media.json")
	original := `{"overview":[]}`
	if err := os.WriteFile(path, []byte(original), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := WriteProjectManifestFile(path, ProjectManifestFile{}); err == nil {
		t.Fatal("expected malformed overview to fail")
	}
	data, err := os.ReadFile(path)
	if err != nil || string(data) != original {
		t.Fatalf("original changed: %q, %v", data, err)
	}
}
