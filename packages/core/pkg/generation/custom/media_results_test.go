package custom

import (
	"strings"
	"testing"
)

func TestDecodeMediaPayloadKeepsLargeIntegerTaskID(t *testing.T) {
	payload, err := decodeMediaPayload(strings.NewReader(`{"id":9007199254740993,"status":"queued"}`))
	if err != nil {
		t.Fatal(err)
	}
	provider := &AsyncMediaProvider{Model: videoModel()}
	if got := provider.taskID(payload); got != "9007199254740993" {
		t.Fatalf("大整数任务 ID 被改写: %q", got)
	}
}

func TestDecodeMediaPayloadRejectsTrailingContent(t *testing.T) {
	if _, err := decodeMediaPayload(strings.NewReader(`{"id":"a"}{"id":"b"}`)); err == nil {
		t.Fatal("尾部多余 JSON 应被拒绝")
	}
}
