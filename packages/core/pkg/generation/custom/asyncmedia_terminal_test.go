package custom

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestAsyncMediaFailedPollReturnsTerminalResponse(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/tasks/task-1" {
			t.Errorf("poll path = %q", r.URL.Path)
		}
		_, _ = w.Write([]byte("{\"status\":\"failed\",\"error\":\"上游余额不足\"}"))
	}))
	defer server.Close()
	model := videoModel()
	model.PollPath = "/tasks/{id}"
	provider := &AsyncMediaProvider{Definition: Definition{BaseURL: server.URL}, Model: model}
	result, err := provider.Get(context.Background(), "route-1:task-1")
	if err != nil {
		t.Fatalf("terminal status must be a response, got error: %v", err)
	}
	if result.Status != "failed" || result.Metadata["error"] != "上游余额不足" {
		t.Fatalf("terminal response = %+v", result)
	}
}
