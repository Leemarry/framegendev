package generation

import (
	"strings"
	"testing"
)

func TestGenerationTaskWithMessageKeepsPartialBatchUsable(t *testing.T) {
	task := GenerationTaskRecord{
		ID:   "task-partial",
		Kind: "image",
		Assets: []GenerationAsset{
			{Kind: "image", SlotIndex: 0, AssetID: "asset-ok"},
		},
	}
	failed := FailedGenerationResponse("task-partial", assertableError("second image failed"))
	failed.Assets = task.Assets

	merged := GenerationTaskWithMessage(task, failed)
	if merged.Status != "completed" {
		t.Fatalf("status = %q, want completed for partial success", merged.Status)
	}
	if !strings.Contains(merged.Message, "部分成功") {
		t.Fatalf("message = %q, want partial-success note", merged.Message)
	}
	if merged.Error == "" {
		t.Fatal("error detail should stay visible on partial success")
	}
}

func TestGenerationTaskWithMessageKeepsFullFailureFailed(t *testing.T) {
	task := GenerationTaskRecord{ID: "task-failed", Kind: "image"}
	failed := FailedGenerationResponse("task-failed", assertableError("provider down"))

	merged := GenerationTaskWithMessage(task, failed)
	if merged.Status != "failed" {
		t.Fatalf("status = %q, want failed when no assets stored", merged.Status)
	}
}

func TestGenerationTaskWithMessageIgnoresDeletedSlotsForPartial(t *testing.T) {
	task := GenerationTaskRecord{
		ID:                "task-deleted",
		Kind:              "image",
		DeletedAssetSlots: []int{0},
		Assets:            []GenerationAsset{{Kind: "image", SlotIndex: 0, AssetID: "asset-gone"}},
	}
	failed := FailedGenerationResponse("task-deleted", assertableError("boom"))
	failed.Assets = task.Assets

	merged := GenerationTaskWithMessage(task, failed)
	if merged.Status != "failed" {
		t.Fatalf("status = %q, want failed when only deleted slots remain", merged.Status)
	}
}

func TestGenerationTaskWithMessageRevealsNewAssetInDeletedPlaceholderSlot(t *testing.T) {
	task := GenerationTaskRecord{
		ID:                "task-placeholder-deleted",
		Kind:              "video",
		DeletedAssetSlots: []int{0},
	}
	completed := GenerationMessageResponse{
		ID:     "task-placeholder-deleted",
		Status: "completed",
		Assets: []GenerationAsset{{Kind: "video", SlotIndex: 0, AssetID: "asset-new"}},
	}

	merged := GenerationTaskWithMessage(task, completed)
	if len(merged.DeletedAssetSlots) != 0 {
		t.Fatalf("deleted slots = %#v, want newly delivered slot visible", merged.DeletedAssetSlots)
	}
}

func TestGenerationTaskWithMessageKeepsDeletedSlotForExistingAsset(t *testing.T) {
	task := GenerationTaskRecord{
		ID:                "task-real-deleted",
		Kind:              "video",
		DeletedAssetSlots: []int{0},
		Assets:            []GenerationAsset{{Kind: "video", SlotIndex: 0, AssetID: "asset-old"}},
	}
	completed := GenerationMessageResponse{
		ID:     "task-real-deleted",
		Status: "completed",
		Assets: []GenerationAsset{{Kind: "video", SlotIndex: 0, AssetID: "asset-new"}},
	}

	merged := GenerationTaskWithMessage(task, completed)
	if len(merged.DeletedAssetSlots) != 1 || merged.DeletedAssetSlots[0] != 0 {
		t.Fatalf("deleted slots = %#v, want real deletion preserved", merged.DeletedAssetSlots)
	}
}

type assertableError string

func (e assertableError) Error() string { return string(e) }
