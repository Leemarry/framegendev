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
	"github.com/mediago-dev/mediago-drama/services/server/internal/http/dto"
	servicedirectorstage "github.com/mediago-dev/mediago-drama/services/server/internal/service/directorstage"
)

type fakeDirectorStageService struct {
	result dto.DirectorStagePlanResponse
	err    error
	got    dto.DirectorStagePlanRequest
}

func (service *fakeDirectorStageService) GeneratePlan(_ context.Context, request dto.DirectorStagePlanRequest) (dto.DirectorStagePlanResponse, error) {
	service.got = request
	return service.result, service.err
}

func TestHandleGeneratePlan(t *testing.T) {
	gin.SetMode(gin.TestMode)
	service := &fakeDirectorStageService{result: dto.DirectorStagePlanResponse{
		Summary: "已生成基础场景",
		Plan: dto.DirectorScenePlan{
			Characters: []dto.DirectorScenePlanCharacter{{Name: "宋明珠", BodyType: "female", Pose: "stand"}},
			Props:      []dto.DirectorScenePlanProp{},
			Cameras:    []dto.DirectorScenePlanCamera{},
		},
	}}
	router := gin.New()
	router.POST("/projects/:projectId/director-stage/plan", NewDirectorStage(service).HandleGeneratePlan)

	body := `{"prompt":"按分镜搭建","storyboard":{"headingText":"段02","markdown":"宋明珠坐在餐桌前"}}`
	response := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/projects/proj-1/director-stage/plan", strings.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(response, request)

	if response.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", response.Code, response.Body.String())
	}
	var envelope struct {
		Success bool `json:"success"`
		Data    struct {
			Summary string `json:"summary"`
			Plan    struct {
				Characters []dto.DirectorScenePlanCharacter `json:"characters"`
			} `json:"plan"`
		} `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if !envelope.Success || envelope.Data.Summary != "已生成基础场景" {
		t.Fatalf("envelope = %#v", envelope)
	}
	if len(envelope.Data.Plan.Characters) != 1 || envelope.Data.Plan.Characters[0].Name != "宋明珠" {
		t.Fatalf("characters = %#v", envelope.Data.Plan.Characters)
	}
	if service.got.Prompt != "按分镜搭建" || service.got.Storyboard.Markdown != "宋明珠坐在餐桌前" {
		t.Fatalf("request = %#v", service.got)
	}
}

func TestHandleGenerateMotionPlanWithPlanner(t *testing.T) {
	gin.SetMode(gin.TestMode)
	service := servicedirectorstage.NewService(func(_ context.Context, request servicedirectorstage.CompletionRequest) (string, error) {
		if !strings.Contains(request.Prompt, "走到门口") || !strings.Contains(request.Prompt, "小明") {
			t.Fatalf("planner missing scene or request: %s", request.Prompt)
		}
		return `{"summary":"走向门口并推近","characters":[{"name":"小明","keyframes":[{"time":0,"position":[0,0,0],"pose":"站立"},{"time":3,"position":[2,0,0],"pose":"行走"}]}],"props":[],"cameras":[{"name":"主机位","keyframes":[{"time":0,"fov":50},{"time":3,"position":[0,1.5,3],"fov":40}]}]}`, nil
	})
	router := gin.New()
	router.POST("/projects/:projectId/director-stage/plan", NewDirectorStage(service).HandleGeneratePlan)
	response := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/projects/project-1/director-stage/plan", strings.NewReader(`{"prompt":"让小明走到门口，镜头推近","existingScene":"角色：小明 (0,0,0)"}`))
	request.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(response, request)
	if response.Code != http.StatusOK {
		t.Fatalf("status %d: %s", response.Code, response.Body.String())
	}
	var envelope struct {
		Data dto.DirectorStagePlanResponse `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil {
		t.Fatal(err)
	}
	if len(envelope.Data.Plan.Characters) != 1 || len(envelope.Data.Plan.Characters[0].Keyframes) != 2 || envelope.Data.Plan.Characters[0].Keyframes[1].Pose != "walk" {
		t.Fatalf("character plan: %#v", envelope.Data.Plan.Characters)
	}
	if len(envelope.Data.Plan.Cameras) != 1 || len(envelope.Data.Plan.Cameras[0].Keyframes) != 2 || envelope.Data.Plan.Cameras[0].Keyframes[1].FOV == nil || *envelope.Data.Plan.Cameras[0].Keyframes[1].FOV != 40 {
		t.Fatalf("camera plan: %#v", envelope.Data.Plan.Cameras)
	}
}

func TestHandleGeneratePlanRejectsMissingProject(t *testing.T) {
	gin.SetMode(gin.TestMode)
	service := &fakeDirectorStageService{}
	router := gin.New()
	router.POST("/director-stage/plan", NewDirectorStage(service).HandleGeneratePlan)

	response := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/director-stage/plan", strings.NewReader(`{"prompt":"搭建"}`))
	request.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(response, request)

	if response.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, body = %s", response.Code, response.Body.String())
	}
}

func TestHandleGeneratePlanMapsServiceErrors(t *testing.T) {
	tests := []struct {
		name        string
		err         error
		wantStatus  int
		wantMessage string
	}{
		{
			name:        "invalid request",
			err:         servicedirectorstage.ErrInvalidRequest,
			wantStatus:  http.StatusBadRequest,
			wantMessage: "请提供有效的分镜内容或场景描述",
		},
		{
			name:        "unavailable",
			err:         servicedirectorstage.ErrModelUnavailable,
			wantStatus:  http.StatusServiceUnavailable,
			wantMessage: "没有可用的文本模型",
		},
		{
			name:        "timeout",
			err:         servicedirectorstage.ErrModelTimeout,
			wantStatus:  http.StatusGatewayTimeout,
			wantMessage: "场景规划超时",
		},
		{
			name:        "invalid plan",
			err:         servicedirectorstage.ErrInvalidPlan,
			wantStatus:  http.StatusBadGateway,
			wantMessage: "模型没有返回可用的场景计划",
		},
		{
			name:        "provider",
			err:         servicedirectorstage.ErrModelFailed,
			wantStatus:  http.StatusBadGateway,
			wantMessage: "场景规划模型调用失败",
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			gin.SetMode(gin.TestMode)
			service := &fakeDirectorStageService{err: test.err}
			router := gin.New()
			router.POST("/projects/:projectId/director-stage/plan", NewDirectorStage(service).HandleGeneratePlan)

			response := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodPost, "/projects/proj-1/director-stage/plan", strings.NewReader(`{"prompt":"搭建"}`))
			request.Header.Set("Content-Type", "application/json")
			router.ServeHTTP(response, request)

			if response.Code != test.wantStatus {
				t.Fatalf("status = %d, want %d; body = %s", response.Code, test.wantStatus, response.Body.String())
			}
			if !strings.Contains(response.Body.String(), test.wantMessage) {
				t.Fatalf("body = %s, want message %q", response.Body.String(), test.wantMessage)
			}
		})
	}
}

func TestHandleGeneratePlanRejectsUnknownFields(t *testing.T) {
	gin.SetMode(gin.TestMode)
	service := &fakeDirectorStageService{}
	router := gin.New()
	router.POST("/projects/:projectId/director-stage/plan", NewDirectorStage(service).HandleGeneratePlan)

	response := httptest.NewRecorder()
	request := httptest.NewRequest(
		http.MethodPost,
		"/projects/proj-1/director-stage/plan",
		strings.NewReader(`{"prompt":"搭建","unexpected":true}`),
	)
	request.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(response, request)

	if response.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, body = %s", response.Code, response.Body.String())
	}
}

func TestWriteDirectorStageErrorHidesUnknownError(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.GET("/test", func(context *gin.Context) {
		writeDirectorStageError(context, errors.New("database password leaked"))
	})
	response := httptest.NewRecorder()
	router.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/test", nil))
	if strings.Contains(response.Body.String(), "database password") {
		t.Fatalf("response leaked internal error: %s", response.Body.String())
	}
}
