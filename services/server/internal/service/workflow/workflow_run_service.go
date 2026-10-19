package workflow

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/http/dto"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
	serviceshared "github.com/mediago-dev/mediago-drama/services/server/internal/service/shared"
)

// Run service sentinel errors mapped to HTTP status codes by handlers.
var (
	// ErrRunNotFound reports a run id that does not exist.
	ErrRunNotFound = errors.New("workflow run not found")
	// ErrStageNotFound reports a stage id that does not belong to the run.
	ErrStageNotFound = errors.New("workflow stage not found")
	// ErrRunNotOpen reports an action that needs a queued, running, or awaiting run.
	ErrRunNotOpen = errors.New("workflow run already finished")
	// ErrRunAwaitingOtherStage reports a confirmation for a stage that is not the awaiting one.
	ErrRunAwaitingOtherStage = errors.New("another stage is awaiting confirmation")
)

// runStagePushes lists the node types that can only run once a user accepted the
// upstream result, mirroring the canvas step-by-step confirmation.
var runGeneratorTypes = map[string]bool{
	"imageGeneration": true,
	"videoGeneration": true,
	"audioGeneration": true,
}

// WorkflowRunStore is the persistence boundary for durable runs.
type WorkflowRunStore interface {
	CreateRun(ctx context.Context, run domain.WorkflowRun) (domain.WorkflowRun, error)
	GetRun(ctx context.Context, runID string) (domain.WorkflowRun, error)
	ListRunsByWorkflow(ctx context.Context, workflowID string, limit int) ([]domain.WorkflowRun, error)
	LatestOpenRun(ctx context.Context, workflowID string) (domain.WorkflowRun, error)
	UpdateRun(ctx context.Context, run domain.WorkflowRun) error
	UpdateStage(ctx context.Context, stage domain.WorkflowStageRun) (domain.WorkflowStageRun, error)
}

// RunService owns durable workflow run state: plan creation, per-stage
// confirmation, reroll, and cancellation. It never fabricates a node output.
type RunService struct {
	workflows WorkflowStore
	runs      WorkflowRunStore
	initErr   error
	newID     func() string
	now       func() time.Time
}

// NewRunService returns a workflow run service.
func NewRunService(workflows WorkflowStore, runs WorkflowRunStore, initErr error) *RunService {
	service := &RunService{
		workflows: workflows,
		runs:      runs,
		initErr:   initErr,
		newID: func() string {
			return serviceshared.MustRandomID("run")
		},
		now: time.Now,
	}
	if service.initErr == nil && (workflows == nil || runs == nil) {
		service.initErr = errors.New("workflow run dependencies are incomplete")
	}
	return service
}

func (service *RunService) ready() error {
	return service.initErr
}

// StartRun creates the durable plan for a workflow graph and marks the first
// stage running. Later stages stay queued until the previous one is confirmed.
func (service *RunService) StartRun(ctx context.Context, request dto.CreateWorkflowRunRequest) (dto.WorkflowRunDTO, error) {
	if err := service.ready(); err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	workflowID := firstNonEmpty(request.WorkflowID, request.CanvasDocumentID)
	workflow, err := service.loadWorkflow(ctx, workflowID)
	if err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	plan, graphHash, err := workflowRunPlan(*workflow)
	if err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	now := service.now()
	stages := make([]domain.WorkflowStageRun, 0, len(plan))
	for index, stage := range plan {
		stages = append(stages, domain.WorkflowStageRun{
			ID:        service.newID(),
			NodeID:    stage.NodeID,
			Label:     stage.Label,
			Index:     index,
			Status:    domain.WorkflowStageStatusQueued,
			CreatedAt: now,
			UpdatedAt: now,
		})
	}
	stages[0].Status = domain.WorkflowStageStatusRunning
	stages[0].Attempt = 1
	started := now
	stages[0].StartedAt = &started
	run := domain.WorkflowRun{
		ID:          service.newID(),
		WorkflowID:  workflow.ID,
		ProjectID:   workflow.ProjectID,
		DocumentID:  firstNonEmpty(request.DocumentID, workflow.DocumentID),
		SectionID:   request.SectionID,
		Status:      domain.WorkflowRunStatusRunning,
		TriggerMode: "manual",
		GraphHash:   graphHash,
		StartedAt:   &started,
		CreatedAt:   now,
		UpdatedAt:   now,
		Stages:      stages,
	}
	created, err := service.runs.CreateRun(ctx, run)
	if err != nil {
		return dto.WorkflowRunDTO{}, fmt.Errorf("creating workflow run: %w", err)
	}
	return toWorkflowRunDTO(created), nil
}

// GetRun returns one run with every stage.
func (service *RunService) GetRun(ctx context.Context, runID string) (dto.WorkflowRunDTO, error) {
	if err := service.ready(); err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	run, err := service.loadRun(ctx, runID)
	if err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	return toWorkflowRunDTO(*run), nil
}

// ListRuns returns the newest runs of a workflow.
func (service *RunService) ListRuns(ctx context.Context, workflowID string) (dto.ListWorkflowRunsResponse, error) {
	if err := service.ready(); err != nil {
		return dto.ListWorkflowRunsResponse{}, err
	}
	workflowID = strings.TrimSpace(workflowID)
	if workflowID == "" {
		return dto.ListWorkflowRunsResponse{}, validationError("workflowId 不能为空")
	}
	runs, err := service.runs.ListRunsByWorkflow(ctx, workflowID, 20)
	if err != nil {
		return dto.ListWorkflowRunsResponse{}, fmt.Errorf("listing workflow runs: %w", err)
	}
	result := make([]dto.WorkflowRunDTO, len(runs))
	for index, run := range runs {
		result[index] = toWorkflowRunDTO(run)
	}
	return dto.ListWorkflowRunsResponse{Runs: result}, nil
}

// ReportStage marks the awaiting stage as completed or failed after the canvas
// reported a real provider outcome, then moves the run forward.
func (service *RunService) ReportStage(ctx context.Context, runID, stageID, status string, candidateCount int, stageErr string) (dto.WorkflowRunDTO, error) {
	if err := service.ready(); err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	normalized := strings.TrimSpace(status)
	if normalized != domain.WorkflowStageStatusAwaiting && normalized != domain.WorkflowStageStatusFailed {
		return dto.WorkflowRunDTO{}, validationError("阶段状态只支持 awaiting 或 failed")
	}
	if candidateCount < 0 {
		return dto.WorkflowRunDTO{}, validationError("候选数量不能为负数")
	}
	run, err := service.loadRun(ctx, runID)
	if err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	if domain.IsTerminalWorkflowRunStatus(run.Status) {
		return dto.WorkflowRunDTO{}, ErrRunNotOpen
	}
	stage, err := openStage(run, stageID)
	if err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	if stage.Status != domain.WorkflowStageStatusRunning {
		return dto.WorkflowRunDTO{}, validationError("当前阶段不在运行中")
	}
	now := service.now()
	stage.Status = normalized
	stage.CandidateCount = candidateCount
	stage.Error = strings.TrimSpace(stageErr)
	stage.UpdatedAt = now
	if normalized == domain.WorkflowStageStatusAwaiting && candidateCount == 0 {
		stage.Status = domain.WorkflowStageStatusFailed
		stage.Error = "任务已结束，但未返回可用结果"
	}
	if stage.Status == domain.WorkflowStageStatusFailed {
		finished := now
		stage.FinishedAt = &finished
		run.Status = domain.WorkflowRunStatusFailed
		run.Error = stage.Error
		run.FinishedAt = &finished
		run.UpdatedAt = now
	}
	if _, err := service.runs.UpdateStage(ctx, *stage); err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	if stage.Status == domain.WorkflowStageStatusAwaiting {
		run.Status = domain.WorkflowRunStatusAwaiting
		run.UpdatedAt = now
	}
	if err := service.runs.UpdateRun(ctx, *run); err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	return service.GetRun(ctx, runID)
}

// ConfirmStage records the accepted candidate and releases the next stage.
func (service *RunService) ConfirmStage(ctx context.Context, runID, stageID string, slotIndex int) (dto.WorkflowRunDTO, error) {
	if err := service.ready(); err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	if slotIndex < 0 {
		return dto.WorkflowRunDTO{}, validationError("slotIndex 不能为负数")
	}
	run, err := service.loadRun(ctx, runID)
	if err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	if domain.IsTerminalWorkflowRunStatus(run.Status) {
		return dto.WorkflowRunDTO{}, ErrRunNotOpen
	}
	stage, err := openStage(run, stageID)
	if err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	if stage.Status != domain.WorkflowStageStatusAwaiting {
		return dto.WorkflowRunDTO{}, validationError("当前阶段还没有待确认的结果")
	}
	if slotIndex >= stage.CandidateCount {
		return dto.WorkflowRunDTO{}, validationError("候选序号超出范围（共 %d 个）", stage.CandidateCount)
	}
	now := service.now()
	slot := slotIndex
	stage.AcceptedSlot = &slot
	stage.Status = domain.WorkflowStageStatusCompleted
	stage.Error = ""
	stage.FinishedAt = &now
	stage.UpdatedAt = now
	if _, err := service.runs.UpdateStage(ctx, *stage); err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	service.advanceRun(run, stage.Index, now)
	for index := range run.Stages {
		if run.Stages[index].ID == stage.ID {
			continue
		}
		if run.Stages[index].Status != domain.WorkflowStageStatusRunning {
			continue
		}
		if run.Stages[index].Attempt == 0 {
			continue
		}
		if _, err := service.runs.UpdateStage(ctx, run.Stages[index]); err != nil {
			return dto.WorkflowRunDTO{}, err
		}
	}
	if err := service.runs.UpdateRun(ctx, *run); err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	return service.GetRun(ctx, runID)
}

// RerollStage discards the awaiting candidates and re-arms the same stage.
func (service *RunService) RerollStage(ctx context.Context, runID, stageID string) (dto.WorkflowRunDTO, error) {
	if err := service.ready(); err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	run, err := service.loadRun(ctx, runID)
	if err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	if domain.IsTerminalWorkflowRunStatus(run.Status) {
		return dto.WorkflowRunDTO{}, ErrRunNotOpen
	}
	stage, err := openStage(run, stageID)
	if err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	if stage.Status != domain.WorkflowStageStatusAwaiting {
		return dto.WorkflowRunDTO{}, validationError("当前阶段没有可重新生成的结果")
	}
	now := service.now()
	stage.Status = domain.WorkflowStageStatusRunning
	stage.Attempt++
	stage.AcceptedSlot = nil
	stage.CandidateCount = 0
	stage.Error = ""
	stage.StartedAt = &now
	stage.FinishedAt = nil
	stage.UpdatedAt = now
	if _, err := service.runs.UpdateStage(ctx, *stage); err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	run.Status = domain.WorkflowRunStatusRunning
	run.Error = ""
	run.FinishedAt = nil
	run.UpdatedAt = now
	if err := service.runs.UpdateRun(ctx, *run); err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	return service.GetRun(ctx, runID)
}

// CancelRun stops the remaining stages without touching already submitted tasks.
func (service *RunService) CancelRun(ctx context.Context, runID string) (dto.WorkflowRunDTO, error) {
	if err := service.ready(); err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	run, err := service.loadRun(ctx, runID)
	if err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	if domain.IsTerminalWorkflowRunStatus(run.Status) {
		return dto.WorkflowRunDTO{}, ErrRunNotOpen
	}
	now := service.now()
	for index := range run.Stages {
		stage := &run.Stages[index]
		switch stage.Status {
		case domain.WorkflowStageStatusQueued:
			stage.Status = domain.WorkflowStageStatusSkipped
			stage.UpdatedAt = now
		case domain.WorkflowStageStatusRunning, domain.WorkflowStageStatusAwaiting:
			stage.Status = domain.WorkflowStageStatusCancelled
			stage.UpdatedAt = now
			if stage.FinishedAt == nil {
				finished := now
				stage.FinishedAt = &finished
			}
		default:
			continue
		}
		if _, err := service.runs.UpdateStage(ctx, *stage); err != nil {
			return dto.WorkflowRunDTO{}, err
		}
	}
	run.Status = domain.WorkflowRunStatusCancelled
	run.Error = ""
	run.FinishedAt = &now
	run.UpdatedAt = now
	if err := service.runs.UpdateRun(ctx, *run); err != nil {
		return dto.WorkflowRunDTO{}, err
	}
	return service.GetRun(ctx, runID)
}

// advanceRun completes the run when no stage is left, otherwise it starts the
// stage that follows the confirmed one.
func (service *RunService) advanceRun(run *domain.WorkflowRun, confirmedIndex int, now time.Time) {
	var next *domain.WorkflowStageRun
	for index := range run.Stages {
		stage := &run.Stages[index]
		if stage.Index <= confirmedIndex || stage.Status != domain.WorkflowStageStatusQueued {
			continue
		}
		next = stage
		break
	}
	if next == nil {
		for index := range run.Stages {
			stage := &run.Stages[index]
			if stage.Status == domain.WorkflowStageStatusQueued {
				next = stage
				break
			}
		}
	}
	if next == nil {
		run.Status = domain.WorkflowRunStatusCompleted
		run.FinishedAt = &now
		run.UpdatedAt = now
		return
	}
	next.Status = domain.WorkflowStageStatusRunning
	next.Attempt++
	next.StartedAt = &now
	next.UpdatedAt = now
	run.Status = domain.WorkflowRunStatusRunning
	run.Error = ""
	run.UpdatedAt = now
}

func (service *RunService) loadWorkflow(ctx context.Context, workflowID string) (*domain.Workflow, error) {
	workflowID = strings.TrimSpace(workflowID)
	if workflowID == "" {
		return nil, validationError("workflowId 不能为空")
	}
	workflow, err := service.workflows.GetByID(ctx, workflowID)
	if err != nil {
		if errors.Is(err, repository.ErrRecordNotFound) {
			return nil, ErrWorkflowNotFound
		}
		return nil, fmt.Errorf("loading workflow: %w", err)
	}
	return workflow, nil
}

func (service *RunService) loadRun(ctx context.Context, runID string) (*domain.WorkflowRun, error) {
	runID = strings.TrimSpace(runID)
	if runID == "" {
		return nil, validationError("runId 不能为空")
	}
	run, err := service.runs.GetRun(ctx, runID)
	if err != nil {
		if errors.Is(err, repository.ErrRecordNotFound) {
			return nil, ErrRunNotFound
		}
		return nil, fmt.Errorf("loading workflow run: %w", err)
	}
	sort.SliceStable(run.Stages, func(left, right int) bool {
		return run.Stages[left].Index < run.Stages[right].Index
	})
	return &run, nil
}

// openStage resolves the stage a run action applies to. A single-stage run uses
// the only stage; multi-stage runs require the caller to pass the stage id.
func openStage(run *domain.WorkflowRun, stageID string) (*domain.WorkflowStageRun, error) {
	stageID = strings.TrimSpace(stageID)
	if stageID == "" {
		return nil, validationError("stageId 不能为空")
	}
	for index := range run.Stages {
		if run.Stages[index].ID == stageID || run.Stages[index].NodeID == stageID {
			return &run.Stages[index], nil
		}
	}
	return nil, ErrStageNotFound
}

type plannedStage struct {
	NodeID string
	Label  string
}

// workflowRunPlan orders the generator nodes exactly like the canvas run plan:
// dependency order, generators only, and a cycle is rejected instead of guessed.
func workflowRunPlan(workflow domain.Workflow) ([]plannedStage, string, error) {
	parsed, err := domain.ParseWorkflow(workflow)
	if err != nil {
		return nil, "", validationError("%s", "画布数据无法解析："+err.Error())
	}
	byID := make(map[string]domain.WorkflowNode, len(parsed.Nodes))
	order := make([]string, 0, len(parsed.Nodes))
	for _, node := range parsed.Nodes {
		byID[node.ID] = node
		order = append(order, node.ID)
	}
	upstream := make(map[string]map[string]bool, len(parsed.Nodes))
	for _, node := range parsed.Nodes {
		upstream[node.ID] = map[string]bool{}
	}
	for _, edge := range parsed.Edges {
		if _, ok := byID[edge.Source]; !ok {
			return nil, "", validationError("画布包含失效连线，请删除后重连")
		}
		if _, ok := byID[edge.Target]; !ok {
			return nil, "", validationError("画布包含失效连线，请删除后重连")
		}
		upstream[edge.Target][edge.Source] = true
	}

	remaining := make(map[string]bool, len(order))
	for _, id := range order {
		remaining[id] = true
	}
	layers := make([][]string, 0, len(order))
	for len(remaining) > 0 {
		ready := make([]string, 0, len(remaining))
		for _, id := range order {
			if !remaining[id] {
				continue
			}
			blocked := false
			for source := range upstream[id] {
				if remaining[source] {
					blocked = true
					break
				}
			}
			if !blocked {
				ready = append(ready, id)
			}
		}
		if len(ready) == 0 {
			return nil, "", validationError("工作流包含循环依赖")
		}
		for _, id := range ready {
			delete(remaining, id)
		}
		layers = append(layers, ready)
	}

	stages := make([]plannedStage, 0, len(order))
	for _, layer := range layers {
		for _, id := range layer {
			node := byID[id]
			if !runGeneratorTypes[node.Type] {
				continue
			}
			stages = append(stages, plannedStage{NodeID: node.ID, Label: nodeLabel(node)})
		}
	}
	if len(stages) == 0 {
		return nil, "", validationError("请先添加图片、视频或音频生成节点")
	}
	return stages, graphFingerprint(parsed), nil
}

func nodeLabel(node domain.WorkflowNode) string {
	if node.Data != nil {
		if label, ok := node.Data["label"].(string); ok && strings.TrimSpace(label) != "" {
			return strings.TrimSpace(label)
		}
	}
	return node.Type
}

// graphFingerprint hashes node types and edges so a stale run is detectable.
func graphFingerprint(parsed *domain.ParsedWorkflow) string {
	parts := make([]string, 0, len(parsed.Nodes)+len(parsed.Edges))
	for _, node := range parsed.Nodes {
		parts = append(parts, "n:"+node.ID+":"+node.Type)
	}
	for _, edge := range parsed.Edges {
		parts = append(parts, "e:"+edge.Source+"|"+edge.SourceHandle+"->"+edge.Target+"|"+edge.TargetHandle)
	}
	sort.Strings(parts)
	sum := sha256.Sum256([]byte(strings.Join(parts, "\n")))
	return hex.EncodeToString(sum[:])[:32]
}

func toWorkflowRunDTO(run domain.WorkflowRun) dto.WorkflowRunDTO {
	stages := make([]dto.WorkflowStageRunDTO, len(run.Stages))
	for index, stage := range run.Stages {
		stages[index] = dto.WorkflowStageRunDTO{
			ID:             stage.ID,
			NodeID:         stage.NodeID,
			Label:          stage.Label,
			Index:          stage.Index,
			Status:         stage.Status,
			Attempt:        stage.Attempt,
			AcceptedSlot:   stage.AcceptedSlot,
			CandidateCount: stage.CandidateCount,
			Error:          stage.Error,
			StartedAt:      stage.StartedAt,
			FinishedAt:     stage.FinishedAt,
		}
	}
	sort.SliceStable(stages, func(left, right int) bool {
		return stages[left].Index < stages[right].Index
	})
	return dto.WorkflowRunDTO{
		ID:          run.ID,
		WorkflowID:  run.WorkflowID,
		ProjectID:   run.ProjectID,
		DocumentID:  run.DocumentID,
		SectionID:   run.SectionID,
		Status:      run.Status,
		TriggerMode: run.TriggerMode,
		GraphHash:   run.GraphHash,
		Error:       run.Error,
		StartedAt:   run.StartedAt,
		FinishedAt:  run.FinishedAt,
		CreatedAt:   run.CreatedAt,
		UpdatedAt:   run.UpdatedAt,
		Stages:      stages,
	}
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if trimmed := strings.TrimSpace(value); trimmed != "" {
			return trimmed
		}
	}
	return ""
}
