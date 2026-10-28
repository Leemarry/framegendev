package settings

import (
	"context"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/custom"
)

func TestCustomVideoTestResumesAcceptedTaskWithoutResubmitting(t *testing.T) {
	var submits atomic.Int32
	var terminal atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodPost && r.URL.Path == "/v1/videos":
			submits.Add(1)
			_, _ = w.Write([]byte("{\"id\":\"task-1\",\"status\":\"queued\"}"))
		case r.Method == http.MethodGet && r.URL.Path == "/v1/videos/task-1":
			if terminal.Load() {
				_, _ = w.Write([]byte("{\"status\":\"failed\",\"error\":\"模型额度不足\"}"))
			} else {
				_, _ = w.Write([]byte("{\"status\":\"processing\"}"))
			}
		default:
			t.Errorf("unexpected request: %s %s", r.Method, r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer server.Close()
	service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
	model := custom.Model{ID: "slow-video", Name: "Slow", Kind: generation.KindVideo, Protocol: custom.Videos, Generation: true}
	definition := custom.Definition{SchemaVersion: 1, ID: "slow", Name: "Slow", BaseURL: server.URL + "/v1", Enabled: true, Models: []custom.Model{model}}
	key := "test-key"
	provider, err := service.SaveCustomProvider(context.Background(), "", CustomProviderMutation{Definition: definition, APIKey: &key})
	if err != nil {
		t.Fatal(err)
	}
	request := CustomProviderTestRequest{Revision: provider.Revision, ModelID: model.ID, Protocol: custom.Videos, Operation: "generate", Prompt: "a cat"}
	ctx, cancel := context.WithTimeout(context.Background(), 80*time.Millisecond)
	defer cancel()
	first, err := service.TestCustomProvider(ctx, "slow", request)
	if err != nil || !first.Pending || first.TaskID == "" || first.Passed {
		t.Fatalf("accepted task should be resumable: %+v, %v", first, err)
	}
	listed, err := service.ListCustomProviders(context.Background())
	if err != nil || len(listed) != 1 || len(listed[0].Tests) != 1 || listed[0].Tests[0].TaskID != first.TaskID {
		t.Fatalf("pending task was not persisted: %+v, %v", listed, err)
	}
	invalid := request
	invalid.TaskID = "route:other-task"
	if _, err := service.TestCustomProvider(context.Background(), "slow", invalid); err == nil {
		t.Fatal("unknown task id must not be polled")
	}
	terminal.Store(true)
	request.TaskID = first.TaskID
	second, err := service.TestCustomProvider(context.Background(), "slow", request)
	if err != nil || second.Pending || second.Passed || !strings.Contains(second.Message, "模型额度不足") {
		t.Fatalf("terminal result = %+v, %v", second, err)
	}
	if submits.Load() != 1 {
		t.Fatalf("paid submissions = %d, want one", submits.Load())
	}
}
