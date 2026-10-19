package handlers

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/mediago-dev/mediago-drama/services/server/internal/http/dto"
	"github.com/mediago-dev/mediago-drama/services/server/internal/http/response"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/workflow"
)

// WorkflowRunHandler owns the durable /flow-runs HTTP API.
type WorkflowRunHandler struct {
	runSvc *workflow.RunService
}

// NewWorkflowRunHandler returns a handler wired to the workflow run service.
func NewWorkflowRunHandler(runSvc *workflow.RunService) *WorkflowRunHandler {
	return &WorkflowRunHandler{runSvc: runSvc}
}

// reportStageRequest is the canvas outcome report for the running stage.
type reportStageRequest struct {
	Status         string `json:"status"`
	CandidateCount int    `json:"candidateCount"`
	Error          string `json:"error"`
}

// StartRun creates a durable run for a workflow.
// @Summary Workflow runs POST /api/v1/flow-runs
// @Tags WorkflowRuns
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Router /api/v1/flow-runs [post]
func (h *WorkflowRunHandler) StartRun(c *gin.Context) {
	var req dto.CreateWorkflowRunRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Error(c, http.StatusBadRequest, "invalid request body")
		return
	}
	run, err := h.runSvc.StartRun(c.Request.Context(), req)
	if err != nil {
		h.handleRunError(c, err)
		return
	}
	response.OK(c, dto.WorkflowRunResponse{Run: run})
}

// ListRuns lists the newest runs of one workflow.
// @Summary Workflow runs GET /api/v1/flow-runs
// @Tags WorkflowRuns
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Router /api/v1/flow-runs [get]
func (h *WorkflowRunHandler) ListRuns(c *gin.Context) {
	result, err := h.runSvc.ListRuns(c.Request.Context(), c.Query("workflowId"))
	if err != nil {
		h.handleRunError(c, err)
		return
	}
	response.OK(c, result)
}

// GetRun returns one run with all stages.
// @Summary Workflow runs GET /api/v1/flow-runs/:runId
// @Tags WorkflowRuns
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Router /api/v1/flow-runs/{runId} [get]
func (h *WorkflowRunHandler) GetRun(c *gin.Context) {
	run, err := h.runSvc.GetRun(c.Request.Context(), c.Param("runId"))
	if err != nil {
		h.handleRunError(c, err)
		return
	}
	response.OK(c, dto.WorkflowRunResponse{Run: run})
}

// ReportStage records the real provider outcome of the running stage.
// @Summary Workflow runs POST /api/v1/flow-runs/:runId/stages/:stageId/report
// @Tags WorkflowRuns
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Router /api/v1/flow-runs/{runId}/stages/{stageId}/report [post]
func (h *WorkflowRunHandler) ReportStage(c *gin.Context) {
	var req reportStageRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Error(c, http.StatusBadRequest, "invalid request body")
		return
	}
	run, err := h.runSvc.ReportStage(
		c.Request.Context(),
		c.Param("runId"),
		c.Param("stageId"),
		req.Status,
		req.CandidateCount,
		req.Error,
	)
	if err != nil {
		h.handleRunError(c, err)
		return
	}
	response.OK(c, dto.WorkflowRunActionResponse{Run: run})
}

// ConfirmStage records the accepted candidate and releases the next stage.
// @Summary Workflow runs POST /api/v1/flow-runs/:runId/stages/:stageId/confirm
// @Tags WorkflowRuns
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Router /api/v1/flow-runs/{runId}/stages/{stageId}/confirm [post]
func (h *WorkflowRunHandler) ConfirmStage(c *gin.Context) {
	var req dto.ConfirmWorkflowStageRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Error(c, http.StatusBadRequest, "invalid request body")
		return
	}
	run, err := h.runSvc.ConfirmStage(c.Request.Context(), c.Param("runId"), c.Param("stageId"), req.SlotIndex)
	if err != nil {
		h.handleRunError(c, err)
		return
	}
	response.OK(c, dto.WorkflowRunActionResponse{Run: run})
}

// RerollStage discards the awaiting candidates and re-arms the stage.
// @Summary Workflow runs POST /api/v1/flow-runs/:runId/stages/:stageId/reroll
// @Tags WorkflowRuns
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Router /api/v1/flow-runs/{runId}/stages/{stageId}/reroll [post]
func (h *WorkflowRunHandler) RerollStage(c *gin.Context) {
	run, err := h.runSvc.RerollStage(c.Request.Context(), c.Param("runId"), c.Param("stageId"))
	if err != nil {
		h.handleRunError(c, err)
		return
	}
	response.OK(c, dto.WorkflowRunActionResponse{Run: run})
}

// CancelRun stops the remaining stages of a run.
// @Summary Workflow runs POST /api/v1/flow-runs/:runId/cancel
// @Tags WorkflowRuns
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Router /api/v1/flow-runs/{runId}/cancel [post]
func (h *WorkflowRunHandler) CancelRun(c *gin.Context) {
	run, err := h.runSvc.CancelRun(c.Request.Context(), c.Param("runId"))
	if err != nil {
		h.handleRunError(c, err)
		return
	}
	response.OK(c, dto.WorkflowRunActionResponse{Run: run})
}

func (h *WorkflowRunHandler) handleRunError(c *gin.Context, err error) {
	var valErr *workflow.ValidationError
	if errors.As(err, &valErr) {
		response.Error(c, http.StatusBadRequest, valErr.Message)
		return
	}

	switch {
	case errors.Is(err, workflow.ErrWorkflowNotFound), errors.Is(err, workflow.ErrRunNotFound):
		response.Error(c, http.StatusNotFound, err.Error())
	case errors.Is(err, workflow.ErrStageNotFound):
		response.Error(c, http.StatusNotFound, err.Error())
	case errors.Is(err, workflow.ErrRunNotOpen), errors.Is(err, workflow.ErrRunAwaitingOtherStage):
		response.Error(c, http.StatusConflict, err.Error())
	default:
		response.Fail(c, http.StatusInternalServerError, "internal server error", err)
	}
}
