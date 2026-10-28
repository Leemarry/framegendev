package automation

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
)

// Executor performs the side effects of one stage. Implementations live outside
// this package: the production one calls the generation service and the document
// store, the test one is a stub. Keeping the boundary here is what makes the
// chain runnable headlessly, in the background, without a browser.
type Executor interface {
	// ExtractEntities writes the catalog entities for a screenplay and returns
	// them with their persisted anchors.
	ExtractEntities(ctx context.Context, target Target) ([]Entity, error)
	// GenerateImages requests reference images for the entities and returns the
	// produced asset ids keyed by section id.
	GenerateImages(ctx context.Context, target Target, entities []Entity) (map[string][]string, error)
	// BuildStoryboard writes shot groups for the screenplay.
	BuildStoryboard(ctx context.Context, target Target, entities []Entity) ([]Shot, error)
	// GenerateVideos requests one video per shot group.
	GenerateVideos(ctx context.Context, target Target, shots []Shot) (map[string][]string, error)
}

// Policy carries the cost and failure limits of a run.
type Policy struct {
	// MaxMediaSubmissions caps how many media items a run may submit. Zero means
	// unlimited; set it when a run is triggered without a human watching.
	MaxMediaSubmissions int
	// MaxAttempts is how many times a failed item is retried inside one run.
	MaxAttempts int
}

// DefaultPolicy keeps an unattended run small: one attempt per item and a media
// cap that matches the server batch limit.
func DefaultPolicy() Policy {
	return Policy{MaxAttempts: 1, MaxMediaSubmissions: 50}
}

// ErrBudgetExceeded stops a run before it submits more media than allowed.
var ErrBudgetExceeded = errors.New("automation media budget exceeded")

// ErrSubmissionUncertain requires checking the original batch before retrying paid media.
var ErrSubmissionUncertain = errors.New("media submission outcome unknown; reconcile original batch before retry")

// ErrInvalidTarget reports a target the chain refuses to run.
var ErrInvalidTarget = errors.New("invalid automation target")

// Engine walks the stage chain for one target.
type Engine struct {
	executor Executor
	policy   Policy
}

// NewEngine builds an engine over an executor.
func NewEngine(executor Executor, policy Policy) *Engine {
	if policy.MaxAttempts <= 0 {
		policy.MaxAttempts = 1
	}
	return &Engine{executor: executor, policy: policy}
}

// Start runs the whole chain and returns the final run record.
func (engine *Engine) Start(ctx context.Context, runID string, target Target) (Run, error) {
	if err := target.Validate(); err != nil {
		run := Run{ID: runID, ProjectID: target.ProjectID, Cursor: PipelineStages[0], Status: RunInvalid}
		return run, fmt.Errorf("%w: %w", ErrInvalidTarget, err)
	}
	run := Run{
		ID:        runID,
		ProjectID: target.ProjectID,
		Status:    RunRunning,
		Stages:    append([]Stage(nil), PipelineStages...),
		Cursor:    PipelineStages[0],
		Steps:     seedSteps(target.Entities),
	}
	return engine.execute(ctx, run, target)
}

// Resume retries only the failed steps of an existing run and continues the
// remaining stages. Produced media is never re-submitted.
func (engine *Engine) Resume(ctx context.Context, run Run, target Target) (Run, error) {
	if run.Status == RunSucceeded {
		return run, nil
	}
	for _, step := range run.Steps {
		if step.Status == StepUncertain {
			return run, ErrSubmissionUncertain
		}
	}
	if err := target.Validate(); err != nil {
		run.Status = RunInvalid
		return run, fmt.Errorf("%w: %w", ErrInvalidTarget, err)
	}
	next := run
	next.Steps = append([]Step(nil), run.Steps...)
	next.CompletedStages = append([]Stage(nil), run.CompletedStages...)
	if run.ProjectID != target.ProjectID {
		return run, fmt.Errorf("%w: resume project mismatch", ErrInvalidTarget)
	}
	next.Status = RunRunning
	if len(next.Steps) == 0 {
		next.Steps = seedSteps(target.Entities)
	}
	for index := range next.Steps {
		if next.Steps[index].Status == StepFailed {
			next.Steps[index].Status = StepNotStarted
			next.Steps[index].Error = ""
		}
	}
	if next.Cursor == "" {
		next.Cursor = PipelineStages[0]
	}
	return engine.execute(ctx, next, target)
}

func seedSteps(entities []Entity) []Step {
	steps := make([]Step, 0, len(entities))
	for _, entity := range entities {
		steps = append(steps, Step{
			Stage:  StageGenerateImages,
			ItemID: entity.SectionID,
			Title:  entity.Title,
			Status: StepNotStarted,
		})
	}
	return steps
}

func (engine *Engine) execute(ctx context.Context, run Run, target Target) (Run, error) {
	if engine.executor == nil {
		run.Status = RunFailed
		return run, errors.New("automation engine has no executor")
	}
	entities := target.Entities
	for _, stage := range PipelineStages {
		if err := ctx.Err(); err != nil {
			run.Status = RunFailed
			return run, err
		}
		run.Cursor = stage
		switch stage {
		case StageExtractEntities:
			if slices.Contains(run.CompletedStages, stage) {
				break
			}
			extracted, err := engine.executor.ExtractEntities(ctx, target)
			if err != nil {
				run.Status = RunFailed
				return run, err
			}
			entities = extracted
			target.Entities = entities
			if err := target.Validate(); err != nil {
				run.Status = RunInvalid
				return run, err
			}
			run.Steps = mergeSteps(run.Steps, seedSteps(entities))
			run.CompletedStages = append(run.CompletedStages, stage)
		case StageBuildStoryboard:
			if slices.Contains(run.CompletedStages, stage) {
				break
			}
			shots, err := engine.executor.BuildStoryboard(ctx, target, entities)
			if err != nil {
				run.Status = RunFailed
				return run, err
			}
			target.Shots = shots
			if err := target.Validate(); err != nil {
				run.Status = RunInvalid
				return run, err
			}
			run.Steps = mergeSteps(run.Steps, shotSteps(shots))
			run.CompletedStages = append(run.CompletedStages, stage)
		case StageGenerateImages:
			attempted := map[string]bool{}
			for {
				ready := []Entity{}
				ids := []string{}
				for _, e := range pendingEntities(run, stage, entities) {
					if !attempted[e.SectionID] && dependenciesReady(run, e.ReferenceSectionIDs) {
						ready = append(ready, e)
						ids = append(ids, e.SectionID)
						attempted[e.SectionID] = true
					}
				}
				if len(ready) == 0 {
					break
				}
				run = engine.runMediaStage(ctx, run, stage, ids, func() (map[string][]string, error) { return engine.executor.GenerateImages(ctx, target, ready) })
			}
			for _, e := range pendingEntities(run, stage, entities) {
				if !attempted[e.SectionID] {
					run.Steps = setStepStatus(run.Steps, stage, e.SectionID, StepFailed, "waiting for reference image dependency; no submission")
				}
			}
		case StageGenerateVideos:
			ready := []Shot{}
			ids := []string{}
			for _, shot := range pendingShots(run, stage, target.Shots) {
				if !dependenciesReady(run, shot.ReferenceSectionIDs) {
					run.Steps = setStepStatus(run.Steps, stage, shot.SectionID, StepFailed, "waiting for reference images; no submission")
					continue
				}
				ready = append(ready, shot)
				ids = append(ids, shot.SectionID)
			}
			if len(ready) > 0 {
				run = engine.runMediaStage(ctx, run, stage, ids, func() (map[string][]string, error) { return engine.executor.GenerateVideos(ctx, target, ready) })
			}
		}
	}
	run.Status = aggregateRunStatus(run)
	return run, nil
}

// runMediaStage accounts only for submitted items and retains successes in a partial result.
func (engine *Engine) runMediaStage(ctx context.Context, run Run, stage Stage, ids []string, call func() (map[string][]string, error)) Run {
	if len(ids) == 0 {
		return run
	}
	if engine.policy.MaxMediaSubmissions > 0 && run.Submissions+len(ids) > engine.policy.MaxMediaSubmissions {
		for _, id := range ids {
			run.Steps = setStepStatus(run.Steps, stage, id, StepFailed, ErrBudgetExceeded.Error())
		}
		return run
	}
	if err := ctx.Err(); err != nil {
		for _, id := range ids {
			run.Steps = setStepStatus(run.Steps, stage, id, StepFailed, err.Error())
		}
		return run
	}
	produced, err := call()
	run.Submissions += len(ids)
	for i := range run.Steps {
		step := &run.Steps[i]
		if step.Stage != stage || !slices.Contains(ids, step.ItemID) {
			continue
		}
		step.Attempts++
		if assets := produced[step.ItemID]; len(assets) > 0 {
			step.Status = StepSucceeded
			step.AssetIDs = assets
			step.Error = ""
			continue
		}
		step.Status = StepFailed
		if errors.Is(err, ErrSubmissionUncertain) {
			step.Status = StepUncertain
		}
		step.Error = "no media produced"
		if err != nil {
			step.Error = err.Error()
		}
	}
	return run
}

func setStepStatus(steps []Step, stage Stage, itemID string, status StepStatus, message string) []Step {
	for index := range steps {
		if steps[index].Stage != stage || steps[index].ItemID != itemID {
			continue
		}
		steps[index].Status = status
		steps[index].Error = message
	}
	return steps
}

// mergeSteps unions freshly seeded steps with the ones a run already carries, so
// re-entering a stage (extract on resume, storyboard rebuild) keeps the status of
// items that are already done instead of resetting them to not_started.
func mergeSteps(existing, seeded []Step) []Step {
	merged := make([]Step, 0, len(existing)+len(seeded))
	seen := make(map[string]bool, len(existing))
	for _, step := range existing {
		merged = append(merged, step)
		seen[stepKey(step)] = true
	}
	for _, step := range seeded {
		if seen[stepKey(step)] {
			continue
		}
		merged = append(merged, step)
	}
	return merged
}

func stepKey(step Step) string {
	return string(step.Stage) + "\x00" + step.ItemID
}

// pendingEntities narrows a stage to the entities that still need media. This is
// what makes a resume cheap: an already succeeded entity is never resubmitted,
// so a retry of one failed item costs exactly one request.
func pendingEntities(run Run, stage Stage, entities []Entity) []Entity {
	done := succeededItems(run, stage)
	pending := make([]Entity, 0, len(entities))
	for _, entity := range entities {
		if done[entity.SectionID] {
			continue
		}
		pending = append(pending, entity)
	}
	return pending
}

// pendingShots is the shot counterpart of pendingEntities.
func pendingShots(run Run, stage Stage, shots []Shot) []Shot {
	done := succeededItems(run, stage)
	pending := make([]Shot, 0, len(shots))
	for _, shot := range shots {
		if done[shot.SectionID] {
			continue
		}
		pending = append(pending, shot)
	}
	return pending
}

func succeededItems(run Run, stage Stage) map[string]bool {
	done := map[string]bool{}
	for _, step := range run.StepsOf(stage) {
		if step.Status == StepSucceeded || step.Status == StepSkipped {
			done[step.ItemID] = true
		}
	}
	return done
}

func shotSteps(shots []Shot) []Step {
	steps := make([]Step, 0, len(shots))
	for _, shot := range shots {
		steps = append(steps, Step{
			Stage:  StageGenerateVideos,
			ItemID: shot.SectionID,
			Title:  shot.Title,
			Status: StepNotStarted,
		})
	}
	return steps
}

func aggregateRunStatus(run Run) RunStatus {
	failed, pending := 0, 0
	for _, step := range run.Steps {
		switch step.Status {
		case StepFailed, StepUncertain:
			failed++
		case StepSucceeded, StepSkipped:
		default:
			pending++
		}
	}
	switch {
	case failed == 0 && pending == 0:
		return RunSucceeded
	case failed > 0 && pending == 0:
		return RunPartial
	case failed > 0:
		return RunPartial
	default:
		return RunRunning
	}
}

// Summary is a one-line, user-facing description of a run. It is deliberately
// short: a background run reports once, it does not restate the skills it used.
func (run Run) Summary() string {
	parts := make([]string, 0, len(run.Stages))
	for _, stage := range run.Stages {
		status := run.StageStatus(stage)
		label := stageLabel(stage)
		switch status {
		case RunSucceeded:
			parts = append(parts, label+" 完成")
		case RunPartial:
			parts = append(parts, label+" 部分失败")
		case RunFailed:
			parts = append(parts, label+" 失败")
		case RunRunning:
			parts = append(parts, label+" 进行中")
		default:
			parts = append(parts, label+" 未开始")
		}
	}
	return strings.Join(parts, " · ")
}

func stageLabel(stage Stage) string {
	switch stage {
	case StageExtractEntities:
		return "抽取实体"
	case StageGenerateImages:
		return "批量出图"
	case StageBuildStoryboard:
		return "生成分镜"
	case StageGenerateVideos:
		return "批量出片"
	default:
		return string(stage)
	}
}
