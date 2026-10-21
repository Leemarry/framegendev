package handlers

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	serviceagent "github.com/mediago-dev/mediago-drama/services/server/internal/service/agent"
)

func newBackendsTestContext(t *testing.T, body string) (*gin.Context, *httptest.ResponseRecorder) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	context, _ := gin.CreateTestContext(recorder)
	context.Request = httptest.NewRequest(http.MethodPost, "/api/v1/agent/backends/active", strings.NewReader(body))
	context.Request.Header.Set("Content-Type", "application/json")
	return context, recorder
}

func TestHandleSelectBackendSwitchesBackend(t *testing.T) {
	store := serviceagent.NewAgentBackendService("")
	handler := NewAgentBackends(store)

	context, recorder := newBackendsTestContext(t, `{"id":"dsh"}`)
	handler.HandleSelectBackend(context)

	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", recorder.Code, recorder.Body.String())
	}
	if got := store.ActiveBackendID(); got != "dsh" {
		t.Fatalf("ActiveBackendID() = %q, want dsh", got)
	}
	if !strings.Contains(recorder.Body.String(), `"activeId":"dsh"`) {
		t.Fatalf("body = %s, want the activeId in the response", recorder.Body.String())
	}
}

func TestHandleSelectBackendRejectsUnknownBackend(t *testing.T) {
	store := serviceagent.NewAgentBackendService("")
	handler := NewAgentBackends(store)

	context, recorder := newBackendsTestContext(t, `{"id":"ollama"}`)
	handler.HandleSelectBackend(context)

	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400; body = %s", recorder.Code, recorder.Body.String())
	}
	if got := store.ActiveBackendID(); got != "codex" {
		t.Fatalf("ActiveBackendID() = %q, want the previous backend to stay active", got)
	}
}

func TestHandleSelectBackendRejectsMalformedBody(t *testing.T) {
	store := serviceagent.NewAgentBackendService("")
	handler := NewAgentBackends(store)

	context, recorder := newBackendsTestContext(t, `{`)
	handler.HandleSelectBackend(context)

	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", recorder.Code)
	}
}

func TestHandleSelectBackendSurfacesPersistFailure(t *testing.T) {
	store := serviceagent.NewAgentBackendService("")
	store.SetActivePersister(func(string) error { return errors.New("disk full") })
	handler := NewAgentBackends(store)

	context, recorder := newBackendsTestContext(t, `{"id":"dsh"}`)
	handler.HandleSelectBackend(context)

	if recorder.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want 500", recorder.Code)
	}
}

func TestHandleSelectBackendWithoutService(t *testing.T) {
	handler := NewAgentBackends(nil)

	context, recorder := newBackendsTestContext(t, `{"id":"dsh"}`)
	handler.HandleSelectBackend(context)

	if recorder.Code != http.StatusServiceUnavailable {
		t.Fatalf("status = %d, want 503", recorder.Code)
	}
}
