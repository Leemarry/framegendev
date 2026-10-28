// Package automation implements the staged document-to-media pipeline that
// chains writing skills, image generation and storyboard video generation into
// one resumable run.
//
// The package owns the orchestration contract only: what the stages are, which
// state transitions are legal, how failures are isolated and how a run resumes.
// Every side effect (reading a screenplay, calling a generation provider,
// writing assets back to a document) is supplied by an Executor implemented
// outside this package, so the chain can be exercised deterministically in
// tests and by any runtime (agent turn, HTTP handler, CLI script).
package automation

import (
	"errors"
	"fmt"
	"slices"
	"strings"
)

// Stage is one step of the production chain. PipelineStages defines the execution order.
type Stage string

const (
	// StageExtractEntities turns screenplay scenes into catalog entities
	// (character / scene / prop) written into their documents.
	StageExtractEntities Stage = "extract_entities"
	// StageGenerateImages produces reference images for those entities.
	StageGenerateImages Stage = "generate_images"
	// StageBuildStoryboard turns the screenplay plus catalog text and real reference links into
	// shot groups, one H2 per group.
	StageBuildStoryboard Stage = "build_storyboard"
	// StageGenerateVideos produces one video per shot group.
	StageGenerateVideos Stage = "generate_videos"
)

// PipelineStages is the ordered chain. Callers must not construct their own
// lists: an added stage is added here and every consumer follows.
var PipelineStages = []Stage{
	StageExtractEntities,
	StageBuildStoryboard,
	StageGenerateImages,
	StageGenerateVideos,
}

// StepStatus is the state of a single item inside one stage.
type StepStatus string

const (
	StepNotStarted StepStatus = "not_started"
	StepQueued     StepStatus = "queued"
	StepRunning    StepStatus = "running"
	StepSucceeded  StepStatus = "succeeded"
	StepFailed     StepStatus = "failed"
	StepUncertain  StepStatus = "needs_reconcile"
	StepSkipped    StepStatus = "skipped"
)

// RunStatus is the aggregate state of one run.
type RunStatus string

const (
	RunPending   RunStatus = "pending"
	RunRunning   RunStatus = "running"
	RunSucceeded RunStatus = "succeeded"
	// RunPartial means the chain finished but at least one step failed.
	RunPartial RunStatus = "partial"
	RunFailed  RunStatus = "failed"
	RunInvalid RunStatus = "invalid"
)

// Step is one entity (or shot group) making its way through one stage.
type Step struct {
	Stage    Stage      `json:"stage"`
	ItemID   string     `json:"itemId"`
	Title    string     `json:"title"`
	Status   StepStatus `json:"status"`
	Attempts int        `json:"attempts"`
	Error    string     `json:"error,omitempty"`
	// AssetIDs holds the media produced for this step (image or video ids).
	AssetIDs []string `json:"assetIds,omitempty"`
}

// Run is the persisted-in-memory record of one chain execution. It carries no
// user document content, only ids and statuses, so it is safe to log or expose.
type Run struct {
	CompletedStages []Stage   `json:"completedStages,omitempty"`
	ID              string    `json:"id"`
	ProjectID       string    `json:"projectId"`
	Status          RunStatus `json:"status"`
	Stages          []Stage   `json:"stages"`
	Steps           []Step    `json:"steps"`
	// Cursor is the stage the run is currently working on.
	Cursor Stage `json:"cursor"`
	// Submissions counts media provider submissions, the cost guard input.
	Submissions int `json:"submissions"`
}

// Target describes what a run operates on: one screenplay document and the
// catalog documents that receive the extracted entities.
type Target struct {
	ProjectID  string `json:"projectId"`
	Screenplay string `json:"screenplayDocumentId"`
	// Catalog maps a document category ("character"/"scene"/"prop") to the
	// book that receives entities of that category.
	Catalog map[string]string `json:"catalog"`
	// Entities are the screenplay-derived entities the run must produce media
	// for. SectionID is the stable anchor id; it must never be guessed.
	Entities []Entity `json:"entities"`
	// Shots are the storyboard groups built for this run.
	Shots []Shot `json:"shots"`
}

// Entity is one catalog entity with the prompt text written for it.
type Entity struct {
	ReferenceSectionIDs []string `json:"referenceSectionIds,omitempty"`
	Category            string   `json:"category"`
	DocumentID          string   `json:"documentId"`
	SectionID           string   `json:"sectionId"`
	Title               string   `json:"title"`
	Prompt              string   `json:"prompt"`
}

// Shot is one storyboard group, ordered by ShotNumber.
type Shot struct {
	DocumentID string `json:"documentId"`
	SectionID  string `json:"sectionId"`
	ShotNumber int    `json:"shotNumber"`
	Title      string `json:"title"`
	Prompt     string `json:"prompt"`
	// ReferenceSectionIDs lists the catalog sections this shot must reference.
	ReferenceSectionIDs []string `json:"referenceSectionIds"`
}

// Validate rejects targets the chain cannot run safely. Missing anchors are
// refused rather than replaced by a hash-derived id, because a drifting section
// id silently orphans every already selected asset.
func (target Target) Validate() error {
	if strings.TrimSpace(target.ProjectID) == "" {
		return errors.New("automation target requires projectId")
	}
	if strings.TrimSpace(target.Screenplay) == "" {
		return errors.New("automation target requires screenplay document")
	}
	seen := map[string]bool{}
	for _, entity := range target.Entities {
		sectionID := strings.TrimSpace(entity.SectionID)
		if sectionID == "" {
			return fmt.Errorf("entity %q has no section anchor", entity.Title)
		}
		if !strings.HasPrefix(sectionID, "section_") {
			return fmt.Errorf("entity %q section %q is not an explicit anchor", entity.Title, sectionID)
		}
		if seen[sectionID] {
			return fmt.Errorf("duplicate entity section %q", sectionID)
		}
		seen[sectionID] = true
		if strings.TrimSpace(target.Catalog[entity.Category]) == "" {
			return fmt.Errorf("entity %q category %q has no target book", entity.Title, entity.Category)
		}
	}
	return validateDependencies(target)
}

// StageStatus derives the aggregate state of one stage from its steps.
func (run Run) StageStatus(stage Stage) RunStatus {
	if slices.Contains(run.CompletedStages, stage) {
		return RunSucceeded
	}
	steps := run.StepsOf(stage)
	if len(steps) == 0 {
		return RunPending
	}
	failed, succeeded, settled := 0, 0, 0
	for _, step := range steps {
		switch step.Status {
		case StepFailed, StepUncertain:
			failed++
			settled++
		case StepSucceeded, StepSkipped:
			succeeded++
			settled++
		}
	}
	switch {
	case settled < len(steps):
		return RunRunning
	case failed == 0:
		return RunSucceeded
	case succeeded == 0:
		return RunFailed
	default:
		return RunPartial
	}
}

// StepsOf returns the steps that belong to one stage.
func (run Run) StepsOf(stage Stage) []Step {
	steps := make([]Step, 0, len(run.Steps))
	for _, step := range run.Steps {
		if step.Stage == stage {
			steps = append(steps, step)
		}
	}
	return steps
}

// RetryableSteps returns the failed steps a resume attempt must retry. It is the
// single definition of "what to rerun": the UI retry button and the engine both
// read it, so a partial run never re-submits already produced media.
func (run Run) RetryableSteps() []Step {
	retryable := make([]Step, 0, len(run.Steps))
	for _, step := range run.Steps {
		if step.Status == StepFailed {
			retryable = append(retryable, step)
		}
	}
	return retryable
}

// IsTerminalStage reports whether the stage is the last one in the chain.
func IsTerminalStage(stage Stage) bool {
	return len(PipelineStages) > 0 && stage == PipelineStages[len(PipelineStages)-1]
}

// NextStage returns the stage after the given one.
func NextStage(stage Stage) (Stage, bool) {
	index := slices.Index(PipelineStages, stage)
	if index < 0 || index+1 >= len(PipelineStages) {
		return "", false
	}
	return PipelineStages[index+1], true
}

// StageSkill maps a stage to the skill that governs it. This keeps the chain and
// the instruction assets in one place: the engine never hardcodes prompt rules,
// it only names the skill the agent must load for that stage.
var StageSkill = map[Stage]string{
	StageExtractEntities: "screenplay-writer,character-writer,scene-writer,prop-writer",
	StageGenerateImages:  "character-image,scene-image,prop-image,image-prompt-standard,image-generation",
	StageBuildStoryboard: "storyboard-writer",
	StageGenerateVideos:  "video-generation",
}
