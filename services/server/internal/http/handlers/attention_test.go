package handlers

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/attention"
)

type stubAttentionStore struct {
	items []attention.Item
	err   error
}

func (stub stubAttentionStore) List() ([]attention.Item, error) {
	return stub.items, stub.err
}

func newAttentionTestContext() (*gin.Context, *httptest.ResponseRecorder) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	context, _ := gin.CreateTestContext(recorder)
	context.Request = httptest.NewRequest(http.MethodGet, "/api/v1/agent/attention", strings.NewReader(""))
	return context, recorder
}

func TestHandleListAgentAttentionReturnsItems(t *testing.T) {
	handler := NewAgentAttention(stubAttentionStore{items: []attention.Item{{
		ID:          "generation_plan:sel-1",
		Kind:        attention.KindGenerationPlan,
		ProjectID:   "project-a",
		ProjectName: "雨夜木屋",
		Title:       "生成 2 张参考图",
		ItemCount:   2,
		CreatedAt:   "2026-10-22T04:00:00Z",
	}}})

	context, recorder := newAttentionTestContext()
	handler.HandleListAgentAttention(context)

	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", recorder.Code, recorder.Body.String())
	}

	var payload struct {
		Success bool             `json:"success"`
		Data    []attention.Item `json:"data"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decoding response: %v", err)
	}
	if !payload.Success {
		t.Fatalf("response not marked successful: %s", recorder.Body.String())
	}
	if len(payload.Data) != 1 || payload.Data[0].ProjectName != "雨夜木屋" {
		t.Fatalf("payload = %#v, want the single pending item", payload.Data)
	}
}

func TestHandleListAgentAttentionReturnsEmptyArrayNotNull(t *testing.T) {
	handler := NewAgentAttention(stubAttentionStore{items: []attention.Item{}})

	context, recorder := newAttentionTestContext()
	handler.HandleListAgentAttention(context)

	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", recorder.Code)
	}
	// 空列表必须是 []，前端靠数组形状判断「没有待确认」。
	if body := recorder.Body.String(); !strings.Contains(body, `"data":[]`) {
		t.Fatalf("body = %s, want an empty array", body)
	}
}

func TestHandleListAgentAttentionFailsLoudly(t *testing.T) {
	handler := NewAgentAttention(stubAttentionStore{err: errors.New("db down")})

	context, recorder := newAttentionTestContext()
	handler.HandleListAgentAttention(context)

	// 读不出来时不能返回 200 空列表，否则用户会以为没有事情等他。
	if recorder.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want 500; body = %s", recorder.Code, recorder.Body.String())
	}
}
