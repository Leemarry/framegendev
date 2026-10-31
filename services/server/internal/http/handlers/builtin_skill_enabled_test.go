package handlers

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestBuiltinSkillEnabledHandler(t *testing.T) {
	store := newPromptPackHandlerTestStore(t)
	router := gin.New()
	router.PUT("/packs/:id/skills/:slug/enabled", NewPromptPacks(store).HandleSetBuiltinSkillEnabled)
	tests := []struct {
		path string
		body string
		want int
	}{
		{"/packs/builtin/skills/novel-writer/enabled", `{"enabled":false}`, http.StatusOK},
		{"/packs/builtin/skills/novel-writer/enabled", `{"enabled":true}`, http.StatusOK},
		{"/packs/builtin/skills/novel-writer/enabled", `{}`, http.StatusBadRequest},
		{"/packs/builtin/skills/novel-writer/enabled", `{"enabled":"yes"}`, http.StatusBadRequest},
		{"/packs/builtin/skills/nonexistent/enabled", `{"enabled":false}`, http.StatusNotFound},
		{"/packs/custom/skills/novel-writer/enabled", `{"enabled":false}`, http.StatusBadRequest},
	}
	for _, test := range tests {
		t.Run(test.path+test.body, func(t *testing.T) {
			request := httptest.NewRequest(http.MethodPut, test.path, strings.NewReader(test.body))
			request.Header.Set("Content-Type", "application/json")
			response := httptest.NewRecorder()
			router.ServeHTTP(response, request)
			if response.Code != test.want {
				t.Fatalf("status = %d, want %d: %s", response.Code, test.want, response.Body.String())
			}
			if test.want == http.StatusOK && !strings.Contains(response.Body.String(), `"skillToggleSupported":true`) {
				t.Fatalf("missing capability marker: %s", response.Body.String())
			}
		})
	}
}
