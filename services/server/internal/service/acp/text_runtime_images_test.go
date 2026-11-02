package acp

import "testing"

func TestUtilityPromptBlocksCarryImages(t *testing.T) {
	blocks, err := utilityPromptBlocks("describe", []string{"data:image/png;base64,YWJj"})
	if err != nil || len(blocks) != 2 || blocks[1].Image == nil || blocks[1].Image.Data != "YWJj" || blocks[1].Image.MimeType != "image/png" {
		t.Fatalf("blocks = %+v, err = %v", blocks, err)
	}
	if _, err := utilityPromptBlocks("describe", []string{"https://example.com/image.png"}); err == nil {
		t.Fatal("external URL must not be silently sent as a local image")
	}
}
