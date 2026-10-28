package handlers

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/gin-gonic/gin"
	serviceagent "github.com/mediago-dev/mediago-drama/services/server/internal/service/agent"
)

func newBackendHealthTestContext(t *testing.T, id string) (*gin.Context, *httptest.ResponseRecorder) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	context, _ := gin.CreateTestContext(recorder)
	context.Request = httptest.NewRequest(http.MethodGet, "/api/v1/agent/backends/"+id+"/health", nil)
	context.Params = gin.Params{{Key: "id", Value: id}}
	return context, recorder
}

func TestHandleBackendHealthReportsUnsupportedBackend(t *testing.T) {
	store := serviceagent.NewAgentBackendService("")
	handler := NewAgentBackends(store)

	context, recorder := newBackendHealthTestContext(t, "codex")
	handler.HandleBackendHealth(context)

	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", recorder.Code, recorder.Body.String())
	}
	if body := recorder.Body.String(); !contains(body, `"state":"unsupported"`) {
		t.Fatalf("body = %s, want an unsupported state", body)
	}
}

func TestHandleBackendHealthReportsBrokenDeepSeekHarness(t *testing.T) {
	store := serviceagent.NewAgentBackendService("")
	store.SetDSHConfig(filepath.Join(t.TempDir(), "missing-dsh.cmd"), "headless", t.TempDir())
	handler := NewAgentBackends(store)

	context, recorder := newBackendHealthTestContext(t, "dsh")
	handler.HandleBackendHealth(context)

	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", recorder.Code, recorder.Body.String())
	}
	body := recorder.Body.String()
	for _, want := range []string{`"state":"error"`, "启动器"} {
		if !contains(body, want) {
			t.Fatalf("body = %s, want it to contain %q", body, want)
		}
	}
}

func TestHandleBackendHealthRequiresStore(t *testing.T) {
	handler := NewAgentBackends(nil)

	context, recorder := newBackendHealthTestContext(t, "dsh")
	handler.HandleBackendHealth(context)

	if recorder.Code != http.StatusServiceUnavailable {
		t.Fatalf("status = %d, want 503", recorder.Code)
	}
}

func contains(haystack string, needle string) bool {
	return len(needle) == 0 || (len(haystack) >= len(needle) && indexOf(haystack, needle) >= 0)
}

func indexOf(haystack string, needle string) int {
	for index := 0; index+len(needle) <= len(haystack); index++ {
		if haystack[index:index+len(needle)] == needle {
			return index
		}
	}
	return -1
}
