package workflow

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/http/dto"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
)

type fakeRunStore struct {
	runs   map[string]domain.WorkflowRun
	nextID int
}

func newFakeRunStore() *fakeRunStore {
	return &fakeRunStore{runs: map[string]domain.WorkflowRun{}}
}

func (store *fakeRunStore) CreateRun(_ context.Context, run domain.WorkflowRun) (domain.WorkflowRun, error) {
	stored := run
	stages := make([]domain.WorkflowStageRun, len(run.Stages))
	copy(stages, run.Stages)
	stored.Stages = stages
	store.runs[run.ID] = stored
	return cloneRun(stored), nil
}

func (store *fakeRunStore) GetRun(_ context.Context, runID string) (domain.WorkflowRun, error) {
	run, ok := store.runs[runID]
	if !ok {
		return domain.WorkflowRun{}, repository.ErrRecordNotFound
	}
	return cloneRun(run), nil
}

func (store *fakeRunStore) ListRunsByWorkflow(_ context.Context, workflowID string, _ int) ([]domain.WorkflowRun, error) {
	result := make([]domain.WorkflowRun, 0, len(store.runs))
	for _, run := range store.runs {
		if run.WorkflowID == workflowID {
			result = append(result, cloneRun(run))
		}
	}
	return result, nil
}

func (store *fakeRunStore) LatestOpenRun(context.Context, string) (domain.WorkflowRun, error) {
	return domain.WorkflowRun{}, repository.ErrRecordNotFound
}

func (store *fakeRunStore) UpdateRun(_ context.Context, run domain.WorkflowRun) error {
	stored, ok := store.runs[run.ID]
	if !ok {
		return repository.ErrRecordNotFound
	}
	stored.Status = run.Status
	stored.Error = run.Error
	stored.StartedAt = run.StartedAt
	stored.FinishedAt = run.FinishedAt
	stored.UpdatedAt = run.UpdatedAt
	store.runs[run.ID] = stored
	return nil
}

func (store *fakeRunStore) UpdateStage(_ context.Context, stage domain.WorkflowStageRun) (domain.WorkflowStageRun, error) {
	for runID, run := range store.runs {
		for index := range run.Stages {
			if run.Stages[index].ID != stage.ID {
				continue
			}
			run.Stages[index] = stage
			store.runs[runID] = run
			return stage, nil
		}
	}
	return domain.WorkflowStageRun{}, repository.ErrRecordNotFound
}

func cloneRun(run domain.WorkflowRun) domain.WorkflowRun {
	clone := run
	stages := make([]domain.WorkflowStageRun, len(run.Stages))
	copy(stages, run.Stages)
	clone.Stages = stages
	return clone
}

func runTestWorkflow(t *testing.T, nodes []map[string]any, edges []map[string]any) domain.Workflow {
	t.Helper()
	rawNodes := make([]json.RawMessage, len(nodes))
	for index, node := range nodes {
		encoded, err := json.Marshal(node)
		if err != nil {
			t.Fatalf("marshalling node: %v", err)
		}
		rawNodes[index] = encoded
	}
	rawEdges := make([]json.RawMessage, len(edges))
	for index, edge := range edges {
		encoded, err := json.Marshal(edge)
		if err != nil {
			t.Fatalf("marshalling edge: %v", err)
		}
		rawEdges[index] = encoded
	}
	return domain.Workflow{
		ID:            "wf-run-1",
		ProjectID:     "proj-1",
		DocumentID:    "doc-1",
		ShotName:      "shot-001",
		Name:          "方案1",
		SchemaVersion: domain.WorkflowSchemaVersion4,
		GraphData:     domain.GraphData{Nodes: rawNodes, Edges: rawEdges},
	}
}

func newRunTestService(t *testing.T, workflow domain.Workflow) (*RunService, *fakeRunStore) {
	t.Helper()
	workflows := newFakeWorkflowStore()
	workflows.workflows[workflow.ID] = &workflow
	runs := newFakeRunStore()
	service := NewRunService(workflows, runs, nil)
	counter := 0
	service.newID = func() string {
		counter++
		return "id-" + string(rune('a'+counter-1))
	}
	base := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	service.now = func() time.Time {
		base = base.Add(time.Second)
		return base
	}
	return service, runs
}

func stageNode(id, label string) map[string]any {
	return map[string]any{
		"id":   id,
		"type": "imageGeneration",
		"data": map[string]any{"label": label, "config": map[string]any{"modelId": "m"}},
	}
}

func TestRunServiceStartsPlanInDependencyOrder(t *testing.T) {
	workflow := runTestWorkflow(t,
		[]map[string]any{
			stageNode("c", "第三步"),
			map[string]any{"id": "text", "type": "textNode", "data": map[string]any{"label": "台词"}},
			stageNode("a", "第一步"),
			stageNode("b", "第二步"),
		},
		[]map[string]any{
			{"id": "e1", "source": "text", "target": "a"},
			{"id": "e2", "source": "a", "target": "b"},
			{"id": "e3", "source": "b", "target": "c"},
		},
	)
	service, _ := newRunTestService(t, workflow)

	run, err := service.StartRun(context.Background(), dto.CreateWorkflowRunRequest{WorkflowID: workflow.ID})
	if err != nil {
		t.Fatalf("StartRun() error = %v", err)
	}
	if run.Status != domain.WorkflowRunStatusRunning {
		t.Fatalf("status = %q, want running", run.Status)
	}
	if len(run.Stages) != 3 {
		t.Fatalf("stages = %d, want 3 generator stages", len(run.Stages))
	}
	order := []string{run.Stages[0].NodeID, run.Stages[1].NodeID, run.Stages[2].NodeID}
	if order[0] != "a" || order[1] != "b" || order[2] != "c" {
		t.Fatalf("stage order = %v, want a, b, c", order)
	}
	if run.Stages[0].Status != domain.WorkflowStageStatusRunning {
		t.Fatalf("first stage status = %q, want running", run.Stages[0].Status)
	}
	for _, stage := range run.Stages[1:] {
		if stage.Status != domain.WorkflowStageStatusQueued {
			t.Fatalf("stage %d status = %q, want queued", stage.Index, stage.Status)
		}
	}
	if run.Stages[0].Label != "第一步" {
		t.Fatalf("label = %q, want 第一步", run.Stages[0].Label)
	}
	if run.GraphHash == "" {
		t.Fatal("graph hash is empty")
	}
}

func TestRunServiceRejectsUnrunnableGraphs(t *testing.T) {
	cases := []struct {
		name     string
		nodes    []map[string]any
		edges    []map[string]any
		wantText string
	}{
		{
			name:     "no generator",
			nodes:    []map[string]any{{"id": "text", "type": "textNode", "data": map[string]any{"label": "台词"}}},
			wantText: "请先添加图片、视频或音频生成节点",
		},
		{
			name:     "cycle",
			nodes:    []map[string]any{stageNode("a", "一"), stageNode("b", "二")},
			edges:    []map[string]any{{"id": "e1", "source": "a", "target": "b"}, {"id": "e2", "source": "b", "target": "a"}},
			wantText: "工作流包含循环依赖",
		},
		{
			name:     "dangling edge",
			nodes:    []map[string]any{stageNode("a", "一")},
			edges:    []map[string]any{{"id": "e1", "source": "a", "target": "ghost"}},
			wantText: "画布包含失效连线，请删除后重连",
		},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			workflow := runTestWorkflow(t, testCase.nodes, testCase.edges)
			service, _ := newRunTestService(t, workflow)
			_, err := service.StartRun(context.Background(), dto.CreateWorkflowRunRequest{WorkflowID: workflow.ID})
			var validation *ValidationError
			if !errors.As(err, &validation) || validation.Message != testCase.wantText {
				t.Fatalf("StartRun() error = %v, want %q", err, testCase.wantText)
			}
		})
	}
}

func TestRunServiceConfirmAdvancesAndCompletes(t *testing.T) {
	workflow := runTestWorkflow(t,
		[]map[string]any{stageNode("a", "第一步"), stageNode("b", "第二步")},
		[]map[string]any{{"id": "e1", "source": "a", "target": "b"}},
	)
	service, _ := newRunTestService(t, workflow)
	ctx := context.Background()
	run, err := service.StartRun(ctx, dto.CreateWorkflowRunRequest{WorkflowID: workflow.ID})
	if err != nil {
		t.Fatalf("StartRun() error = %v", err)
	}

	if _, err := service.ConfirmStage(ctx, run.ID, run.Stages[0].ID, 0); err == nil {
		t.Fatal("ConfirmStage(running stage) error = nil, want validation error")
	}
	awaiting, err := service.ReportStage(ctx, run.ID, run.Stages[0].ID, domain.WorkflowStageStatusAwaiting, 2, "")
	if err != nil {
		t.Fatalf("ReportStage() error = %v", err)
	}
	if awaiting.Status != domain.WorkflowRunStatusAwaiting {
		t.Fatalf("run status = %q, want awaiting", awaiting.Status)
	}
	if awaiting.Stages[0].CandidateCount != 2 {
		t.Fatalf("candidate count = %d, want 2", awaiting.Stages[0].CandidateCount)
	}
	if _, err := service.ConfirmStage(ctx, run.ID, run.Stages[0].ID, 2); err == nil {
		t.Fatal("ConfirmStage(out of range) error = nil, want validation error")
	}

	next, err := service.ConfirmStage(ctx, run.ID, run.Stages[0].ID, 1)
	if err != nil {
		t.Fatalf("ConfirmStage() error = %v", err)
	}
	if next.Status != domain.WorkflowRunStatusRunning {
		t.Fatalf("run status = %q, want running", next.Status)
	}
	if next.Stages[0].Status != domain.WorkflowStageStatusCompleted {
		t.Fatalf("stage 1 status = %q, want completed", next.Stages[0].Status)
	}
	if next.Stages[0].AcceptedSlot == nil || *next.Stages[0].AcceptedSlot != 1 {
		t.Fatalf("accepted slot = %v, want 1", next.Stages[0].AcceptedSlot)
	}
	if next.Stages[1].Status != domain.WorkflowStageStatusRunning {
		t.Fatalf("stage 2 status = %q, want running", next.Stages[1].Status)
	}

	if _, err := service.ReportStage(ctx, run.ID, next.Stages[1].ID, domain.WorkflowStageStatusAwaiting, 1, ""); err != nil {
		t.Fatalf("ReportStage(second) error = %v", err)
	}
	done, err := service.ConfirmStage(ctx, run.ID, next.Stages[1].ID, 0)
	if err != nil {
		t.Fatalf("ConfirmStage(last) error = %v", err)
	}
	if done.Status != domain.WorkflowRunStatusCompleted || done.FinishedAt == nil {
		t.Fatalf("run = %+v, want completed with finish time", done)
	}
	if _, err := service.ConfirmStage(ctx, run.ID, done.Stages[1].ID, 0); !errors.Is(err, ErrRunNotOpen) {
		t.Fatalf("ConfirmStage(finished run) error = %v, want ErrRunNotOpen", err)
	}
}

func TestRunServiceRerollAndFailure(t *testing.T) {
	workflow := runTestWorkflow(t, []map[string]any{stageNode("a", "第一步")}, nil)
	service, _ := newRunTestService(t, workflow)
	ctx := context.Background()
	run, err := service.StartRun(ctx, dto.CreateWorkflowRunRequest{WorkflowID: workflow.ID})
	if err != nil {
		t.Fatalf("StartRun() error = %v", err)
	}
	if _, err := service.ReportStage(ctx, run.ID, run.Stages[0].ID, domain.WorkflowStageStatusAwaiting, 2, ""); err != nil {
		t.Fatalf("ReportStage() error = %v", err)
	}
	rerolled, err := service.RerollStage(ctx, run.ID, run.Stages[0].ID)
	if err != nil {
		t.Fatalf("RerollStage() error = %v", err)
	}
	if rerolled.Status != domain.WorkflowRunStatusRunning {
		t.Fatalf("run status = %q, want running", rerolled.Status)
	}
	if rerolled.Stages[0].Attempt != 2 || rerolled.Stages[0].CandidateCount != 0 || rerolled.Stages[0].AcceptedSlot != nil {
		t.Fatalf("stage after reroll = %+v, want attempt 2 and cleared candidates", rerolled.Stages[0])
	}
	if _, err := service.RerollStage(ctx, run.ID, run.Stages[0].ID); err == nil {
		t.Fatal("RerollStage(running) error = nil, want validation error")
	}

	failed, err := service.ReportStage(ctx, run.ID, run.Stages[0].ID, domain.WorkflowStageStatusFailed, 0, "模型返回 500")
	if err != nil {
		t.Fatalf("ReportStage(failed) error = %v", err)
	}
	if failed.Status != domain.WorkflowRunStatusFailed || failed.Error != "模型返回 500" {
		t.Fatalf("run = %+v, want failed with provider error", failed)
	}
	if failed.Stages[0].Status != domain.WorkflowStageStatusFailed {
		t.Fatalf("stage status = %q, want failed", failed.Stages[0].Status)
	}
}

func TestRunServiceAwaitingWithoutCandidatesFails(t *testing.T) {
	workflow := runTestWorkflow(t, []map[string]any{stageNode("a", "第一步")}, nil)
	service, _ := newRunTestService(t, workflow)
	ctx := context.Background()
	run, err := service.StartRun(ctx, dto.CreateWorkflowRunRequest{WorkflowID: workflow.ID})
	if err != nil {
		t.Fatalf("StartRun() error = %v", err)
	}
	result, err := service.ReportStage(ctx, run.ID, run.Stages[0].ID, domain.WorkflowStageStatusAwaiting, 0, "")
	if err != nil {
		t.Fatalf("ReportStage() error = %v", err)
	}
	if result.Status != domain.WorkflowRunStatusFailed {
		t.Fatalf("run status = %q, want failed when no candidate returned", result.Status)
	}
	if result.Stages[0].Error == "" {
		t.Fatal("stage error is empty, want a truthful reason")
	}
}

func TestRunServiceCancelSkipsQueuedStages(t *testing.T) {
	workflow := runTestWorkflow(t,
		[]map[string]any{stageNode("a", "第一步"), stageNode("b", "第二步")},
		[]map[string]any{{"id": "e1", "source": "a", "target": "b"}},
	)
	service, _ := newRunTestService(t, workflow)
	ctx := context.Background()
	run, err := service.StartRun(ctx, dto.CreateWorkflowRunRequest{WorkflowID: workflow.ID})
	if err != nil {
		t.Fatalf("StartRun() error = %v", err)
	}
	cancelled, err := service.CancelRun(ctx, run.ID)
	if err != nil {
		t.Fatalf("CancelRun() error = %v", err)
	}
	if cancelled.Status != domain.WorkflowRunStatusCancelled || cancelled.FinishedAt == nil {
		t.Fatalf("run = %+v, want cancelled with finish time", cancelled)
	}
	if cancelled.Stages[0].Status != domain.WorkflowStageStatusCancelled {
		t.Fatalf("running stage = %q, want cancelled", cancelled.Stages[0].Status)
	}
	if cancelled.Stages[1].Status != domain.WorkflowStageStatusSkipped {
		t.Fatalf("queued stage = %q, want skipped", cancelled.Stages[1].Status)
	}
	if _, err := service.CancelRun(ctx, run.ID); !errors.Is(err, ErrRunNotOpen) {
		t.Fatalf("CancelRun(again) error = %v, want ErrRunNotOpen", err)
	}
}

func TestRunServiceErrors(t *testing.T) {
	workflow := runTestWorkflow(t, []map[string]any{stageNode("a", "第一步")}, nil)
	service, _ := newRunTestService(t, workflow)
	ctx := context.Background()

	if _, err := service.StartRun(ctx, dto.CreateWorkflowRunRequest{}); err == nil {
		t.Fatal("StartRun(no workflow) error = nil, want validation error")
	}
	if _, err := service.StartRun(ctx, dto.CreateWorkflowRunRequest{WorkflowID: "wf-missing"}); !errors.Is(err, ErrWorkflowNotFound) {
		t.Fatalf("StartRun(missing) error = %v, want ErrWorkflowNotFound", err)
	}
	if _, err := service.GetRun(ctx, "run-missing"); !errors.Is(err, ErrRunNotFound) {
		t.Fatalf("GetRun(missing) error = %v, want ErrRunNotFound", err)
	}

	run, err := service.StartRun(ctx, dto.CreateWorkflowRunRequest{WorkflowID: workflow.ID})
	if err != nil {
		t.Fatalf("StartRun() error = %v", err)
	}
	if _, err := service.ReportStage(ctx, run.ID, "ghost", domain.WorkflowStageStatusAwaiting, 1, ""); !errors.Is(err, ErrStageNotFound) {
		t.Fatalf("ReportStage(unknown stage) error = %v, want ErrStageNotFound", err)
	}
	if _, err := service.ReportStage(ctx, run.ID, run.Stages[0].ID, "done", 1, ""); err == nil {
		t.Fatal("ReportStage(bad status) error = nil, want validation error")
	}
	if _, err := service.ConfirmStage(ctx, run.ID, "ghost", 0); !errors.Is(err, ErrStageNotFound) {
		t.Fatalf("ConfirmStage(unknown stage) error = %v, want ErrStageNotFound", err)
	}
	if _, err := service.ListRuns(ctx, ""); err == nil {
		t.Fatal("ListRuns(no workflow) error = nil, want validation error")
	}
	runs, err := service.ListRuns(ctx, workflow.ID)
	if err != nil || len(runs.Runs) != 1 {
		t.Fatalf("ListRuns() = %d, %v, want 1 run", len(runs.Runs), err)
	}
}
