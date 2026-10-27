package generation

import (
	"strings"
	"testing"

	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

func TestResolveGenerationReferencesRejectsUnsupportedRoutes(t *testing.T) {
	route := coregeneration.ModelRoute{ID: "route-without-reference-support", Kind: coregeneration.KindImage}
	tests := []struct {
		name    string
		request generationMessageRequest
	}{
		{name: "asset id", request: generationMessageRequest{ReferenceAssetIDs: []string{"asset-1"}}},
		{name: "reference url", request: generationMessageRequest{ReferenceURLs: []string{"https://example.test/reference.png"}}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			workflow := &GenerationService{}
			_, err := workflow.resolveGenerationReferences(route, test.request)
			if err == nil {
				t.Fatal("resolveGenerationReferences() accepted references for an unsupported route")
			}
			if !strings.Contains(err.Error(), route.ID) {
				t.Fatalf("error = %q, want route id %q", err, route.ID)
			}
		})
	}
}

func TestGenerationTaskFromMessageKeepsExplicitReferenceSnapshot(t *testing.T) {
	request := GenerationMessageRequest{
		Prompt:            "character reference",
		ReferenceAssetIDs: []string{"main-image", "section-extra"},
		ReferenceURLs:     []string{"https://example.test/reference.png"},
		ReferenceBindings: []GenerationReferenceBinding{
			{
				AssetID:       "section-extra",
				BlockID:       "section-1",
				DocumentID:    "doc-1",
				ReferenceName: "角色参考",
			},
		},
	}
	task := GenerationTaskFromMessage(
		request,
		coregeneration.ModelRoute{ID: "route-image", Kind: coregeneration.KindImage},
		GenerationMessageResponse{ID: "task-reference-snapshot"},
	)

	if len(task.ReferenceAssetIDs) != 2 {
		t.Fatalf("reference asset ids = %#v, want both explicit references", task.ReferenceAssetIDs)
	}
	if task.ReferenceAssetIDs[0] != "main-image" || task.ReferenceAssetIDs[1] != "section-extra" {
		t.Fatalf("reference asset ids = %#v, want stable order", task.ReferenceAssetIDs)
	}
	if len(task.ReferenceURLs) != 1 || task.ReferenceURLs[0] != "https://example.test/reference.png" {
		t.Fatalf("reference urls = %#v, want persisted url", task.ReferenceURLs)
	}
	if task.Params["_mediago_reference_bindings"] == nil {
		t.Fatal("reference bindings were not persisted in task params")
	}
}
