package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	service "github.com/mediago-dev/mediago-drama/services/server/internal/service/generation"
)

type fakeTextCompletionService struct {
	text  string
	err   error
	got   service.TextCompletionRequest
	calls int
}

func (fake *fakeTextCompletionService) CompleteText(_ context.Context, request service.TextCompletionRequest) (string, error) {
	fake.calls++
	fake.got = request
	return fake.text, fake.err
}

func TestHandleCompleteText(t *testing.T) {
	gin.SetMode(gin.TestMode)
	completion := &fakeTextCompletionService{text: `[{"id":"c1","text":"Hello"}]`}
	router := gin.New()
	router.POST("/generation/text/complete", NewGenerationText(completion).HandleCompleteText)

	response := httptest.NewRecorder()
	request := httptest.NewRequest(
		http.MethodPost,
		"/generation/text/complete",
		strings.NewReader(`{"prompt":"translate","systemInstruction":"be exact","routeId":"route-a","model":"model-a"}`),
	)
	request.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(response, request)

	if response.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", response.Code, response.Body.String())
	}
	var envelope struct {
		Success bool `json:"success"`
		Data    struct {
			Text string `json:"text"`
		} `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if !envelope.Success || envelope.Data.Text != completion.text {
		t.Fatalf("envelope = %#v", envelope)
	}
	if completion.got.Prompt != "translate" ||
		completion.got.SystemInstruction != "be exact" ||
		completion.got.RouteID != "route-a" ||
		completion.got.Model != "model-a" {
		t.Fatalf("request = %#v", completion.got)
	}
}

func TestHandleCompleteTextRejectsEmptyPrompt(t *testing.T) {
	gin.SetMode(gin.TestMode)
	completion := &fakeTextCompletionService{}
	router := gin.New()
	router.POST("/generation/text/complete", NewGenerationText(completion).HandleCompleteText)

	response := httptest.NewRecorder()
	request := httptest.NewRequest(
		http.MethodPost,
		"/generation/text/complete",
		strings.NewReader(`{"prompt":"  "}`),
	)
	request.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(response, request)

	if response.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, body = %s", response.Code, response.Body.String())
	}
	if completion.calls != 0 {
		t.Fatalf("CompleteText calls = %d, want 0", completion.calls)
	}
}

func TestHandleCompleteTextMapsServiceFailure(t *testing.T) {
	gin.SetMode(gin.TestMode)
	completion := &fakeTextCompletionService{err: errors.New("provider unavailable")}
	router := gin.New()
	router.POST("/generation/text/complete", NewGenerationText(completion).HandleCompleteText)

	response := httptest.NewRecorder()
	request := httptest.NewRequest(
		http.MethodPost,
		"/generation/text/complete",
		strings.NewReader(`{"prompt":"translate"}`),
	)
	request.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(response, request)

	if response.Code != http.StatusBadGateway {
		t.Fatalf("status = %d, body = %s", response.Code, response.Body.String())
	}
	if !strings.Contains(response.Body.String(), "文本模型调用失败") {
		t.Fatalf("body = %s", response.Body.String())
	}
}
