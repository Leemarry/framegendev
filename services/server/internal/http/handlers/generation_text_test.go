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

func TestHandleCompleteTextForwardsExplicitImageAttempt(t *testing.T) {
	gin.SetMode(gin.TestMode)
	completion := &fakeTextCompletionService{text: "ok"}
	router := gin.New()
	router.POST("/generation/text/complete", NewGenerationText(completion).HandleCompleteText)
	request := httptest.NewRequest(http.MethodPost, "/generation/text/complete", strings.NewReader(`{"prompt":"analyze","systemInstruction":"style assistant","executor":"codex","tryImageInput":true,"referenceUrls":["data:image/png;base64,YWJj"]}`))
	request.Header.Set("Content-Type", "application/json")
	response := httptest.NewRecorder()
	router.ServeHTTP(response, request)
	if response.Code != http.StatusOK || !completion.got.TryImageInput || completion.got.Executor != "codex" || len(completion.got.ReferenceURLs) != 1 || completion.got.SystemInstruction != "style assistant" {
		t.Fatalf("status=%d request=%+v body=%s", response.Code, completion.got, response.Body.String())
	}
}

func TestHandleCompleteTextAcceptsLongChineseSystemInstruction(t *testing.T) {
	gin.SetMode(gin.TestMode)
	completion := &fakeTextCompletionService{text: "ok"}
	router := gin.New()
	router.POST("/generation/text/complete", NewGenerationText(completion).HandleCompleteText)
	instruction := strings.Repeat("画风", 1000)
	body, err := json.Marshal(map[string]string{"prompt": "analyze", "systemInstruction": instruction})
	if err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodPost, "/generation/text/complete", strings.NewReader(string(body)))
	request.Header.Set("Content-Type", "application/json")
	response := httptest.NewRecorder()
	router.ServeHTTP(response, request)
	if response.Code != http.StatusOK || completion.got.SystemInstruction != instruction {
		t.Fatalf("status=%d system bytes=%d", response.Code, len(completion.got.SystemInstruction))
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
