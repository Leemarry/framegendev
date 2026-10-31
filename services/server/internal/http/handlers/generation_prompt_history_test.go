package handlers

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/mediago-dev/mediago-drama/services/server/internal/http/dto"
)

type fakePromptHistoryService struct {
	GenerationTaskService
	projectID, documentID, sectionID, sessionID, kind string
}

func (service *fakePromptHistoryService) ListPromptOptimizationHistory(_ context.Context, projectID, documentID, sectionID, sessionID, kind string) (dto.GenerationPromptOptimizationHistoryResponse, error) {
	service.projectID, service.documentID, service.sectionID, service.sessionID, service.kind = projectID, documentID, sectionID, sessionID, kind
	return dto.GenerationPromptOptimizationHistoryResponse{Snapshots: []dto.GenerationPromptOptimizationSnapshot{{ID: "opt-a"}}}, nil
}

func TestHandlePromptOptimizationHistory(t *testing.T) {
	gin.SetMode(gin.TestMode)
	service := &fakePromptHistoryService{}
	router := gin.New()
	router.GET("/history", NewGenerationTasks(service).HandlePromptOptimizationHistory)
	for _, tc := range []struct {
		query  string
		status int
	}{
		{"?projectId=p&documentId=d&sectionId=s&kind=video", http.StatusOK},
		{"?sessionId=session-a&kind=image", http.StatusOK},
		{"?projectId=p&kind=video", http.StatusBadRequest},
		{"?sessionId=session-a&kind=unknown", http.StatusBadRequest},
	} {
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/history"+tc.query, nil))
		if recorder.Code != tc.status {
			t.Fatalf("%s: status=%d body=%s", tc.query, recorder.Code, recorder.Body.String())
		}
	}
	if service.sessionID != "session-a" || service.kind != "image" {
		t.Fatalf("session=%q kind=%q", service.sessionID, service.kind)
	}
}
