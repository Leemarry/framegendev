package mcp

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"sync"
	"time"

	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/automation"
)

// ErrAutomationUnavailable means the MCP adapter has no base URL to reach the
// running server, so a run cannot be started from this process.
var ErrAutomationUnavailable = errors.New("automation requires a reachable server base URL")

// automationStore keeps runs in memory. A run holds ids and statuses only, so
// the store never carries document content.
type automationStore struct {
	mu   sync.Mutex
	runs map[string]*automationEntry
}

type automationEntry struct {
	run     automation.Run
	target  automation.Target
	media   automation.MediaSettings
	policy  automation.Policy
	updated time.Time
}

func newAutomationStore() *automationStore {
	return &automationStore{runs: map[string]*automationEntry{}}
}

// newAutomationRunID returns an unguessable run id; two agents must never share
// a run by accident.
func newAutomationRunID() string {
	buffer := make([]byte, 8)
	if _, err := rand.Read(buffer); err != nil {
		return fmt.Sprintf("run-%d", time.Now().UnixNano())
	}
	return "run-" + hex.EncodeToString(buffer)
}

func (store *automationStore) put(run automation.Run, target automation.Target, media automation.MediaSettings, policy automation.Policy) {
	store.mu.Lock()
	defer store.mu.Unlock()
	entry := store.runs[run.ID]
	if entry == nil {
		entry = &automationEntry{}
		store.runs[run.ID] = entry
	}
	entry.run = run
	entry.target = target
	entry.media = media
	entry.policy = policy
	entry.updated = time.Now()
}

func (store *automationStore) get(runID string) (automationEntry, bool) {
	store.mu.Lock()
	defer store.mu.Unlock()
	entry, ok := store.runs[runID]
	if !ok {
		return automationEntry{}, false
	}
	return *entry, true
}

// RunAutomation starts one production chain in the background and returns the
// run id immediately. A run outlives the agent turn, so the agent can end its
// turn right after this call.
func (adapter *Adapter) RunAutomation(ctx context.Context, projectID string, input mediamcp.RunAutomationInput) (mediamcp.AutomationRunOutput, error) {
	if strings.TrimSpace(adapter.automationBaseURL) == "" {
		return mediamcp.AutomationRunOutput{}, ErrAutomationUnavailable
	}
	target := automationTarget(input, firstNonEmpty(projectID, input.ProjectID))
	if err := target.Validate(); err != nil {
		return mediamcp.AutomationRunOutput{}, err
	}
	media := automation.MediaSettings{
		FamilyID:  input.Media.FamilyID,
		VersionID: input.Media.VersionID,
		RouteID:   input.Media.RouteID,
		Provider:  input.Media.Provider,
		ModelID:   input.Media.ModelID,
		Model:     input.Media.Model,
		Params:    input.Media.Params,
	}
	if strings.TrimSpace(media.RouteID) == "" {
		return mediamcp.AutomationRunOutput{}, errors.New("生成设置缺少 routeId")
	}
	policy := automation.DefaultPolicy()
	if input.MaxMediaSubmissions > 0 {
		policy.MaxMediaSubmissions = input.MaxMediaSubmissions
	}
	runID := newAutomationRunID()
	if err := adapter.automationStart(runID, target, media, policy); err != nil {
		return mediamcp.AutomationRunOutput{}, err
	}
	return adapter.automationOutput(runID)
}

// GetAutomationRun reads one run by id.
func (adapter *Adapter) GetAutomationRun(ctx context.Context, projectID string, input mediamcp.AutomationRunInput) (mediamcp.AutomationRunOutput, error) {
	return adapter.automationOutput(input.RunID)
}

// RetryAutomationRun re-runs only the failed items of a finished run.
func (adapter *Adapter) RetryAutomationRun(ctx context.Context, projectID string, input mediamcp.AutomationRetryInput) (mediamcp.AutomationRunOutput, error) {
	entry, ok := adapter.automationRuns.get(input.RunID)
	if !ok {
		return mediamcp.AutomationRunOutput{}, fmt.Errorf("run not found: %s", input.RunID)
	}
	if strings.TrimSpace(adapter.automationBaseURL) == "" {
		return mediamcp.AutomationRunOutput{}, ErrAutomationUnavailable
	}
	if entry.run.Status == automation.RunRunning || entry.run.Status == automation.RunPending {
		return mediamcp.AutomationRunOutput{}, errors.New("automation run is already active")
	}
	if err := adapter.automationStart(entry.run.ID, entry.target, entry.media, entry.policy, &entry.run); err != nil {
		return mediamcp.AutomationRunOutput{}, err
	}
	return adapter.automationOutput(entry.run.ID)
}

// automationStart launches a run without blocking the caller.
func (adapter *Adapter) automationStart(runID string, target automation.Target, media automation.MediaSettings, policy automation.Policy, previous ...*automation.Run) error {
	runState := automation.Run{ID: runID, ProjectID: target.ProjectID, Status: automation.RunPending, Stages: append([]automation.Stage(nil), automation.PipelineStages...)}
	if len(previous) > 0 && previous[0] != nil {
		runState = *previous[0]
	}
	runState.Status = automation.RunRunning
	adapter.automationRuns.mu.Lock()
	if existing := adapter.automationRuns.runs[runID]; existing != nil && (existing.run.Status == automation.RunRunning || existing.run.Status == automation.RunPending) {
		adapter.automationRuns.mu.Unlock()
		return errors.New("automation run is already active")
	}
	adapter.automationRuns.runs[runID] = &automationEntry{run: runState, target: target, media: media, policy: policy, updated: time.Now()}
	adapter.automationRuns.mu.Unlock()
	executor := automation.NewHTTPExecutor(adapter.automationBaseURL, media)
	engine := automation.NewEngine(executor, policy)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
		defer cancel()
		var run automation.Run
		var err error
		if len(previous) > 0 && previous[0] != nil {
			run, err = engine.Resume(ctx, *previous[0], target)
		} else {
			run, err = engine.Start(ctx, runID, target)
		}
		if err != nil {
			run.ID = runID
			run.ProjectID = target.ProjectID
			run.Status = automation.RunFailed
		}
		adapter.automationRuns.put(run, target, media, policy)
	}()
	return nil
}

// automationOutput renders a stored run for an agent.
func (adapter *Adapter) automationOutput(runID string) (mediamcp.AutomationRunOutput, error) {
	entry, ok := adapter.automationRuns.get(runID)
	if !ok {
		return mediamcp.AutomationRunOutput{}, fmt.Errorf("run not found: %s", runID)
	}
	output := mediamcp.AutomationRunOutput{
		RunID:       entry.run.ID,
		ProjectID:   entry.run.ProjectID,
		Status:      string(entry.run.Status),
		Submissions: entry.run.Submissions,
	}
	for _, stage := range automation.PipelineStages {
		stageOutput := mediamcp.AutomationStageOutput{Stage: string(stage)}
		for _, step := range entry.run.Steps {
			if step.Stage != stage {
				continue
			}
			switch step.Status {
			case automation.StepSucceeded:
				stageOutput.Succeeded++
			case automation.StepFailed, automation.StepUncertain:
				stageOutput.Failed++
			case automation.StepRunning, automation.StepQueued:
				stageOutput.Running++
			}
			stageOutput.Items = append(stageOutput.Items, mediamcp.AutomationItemOutput{
				Title:    step.Title,
				Status:   string(step.Status),
				Attempts: step.Attempts,
				AssetIDs: step.AssetIDs,
				Error:    step.Error,
			})
		}
		output.Stages = append(output.Stages, stageOutput)
	}
	return output, nil
}

// serverOrigin turns the agent bridge URL into the server origin the automation
// tools call back to. Host and port come from the configured bridge URL only,
// so no port is hardcoded here.
func serverOrigin(bridgeURL string) string {
	trimmed := strings.TrimSpace(bridgeURL)
	if trimmed == "" {
		return ""
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Scheme == "" || parsed.Host == "" {
		return ""
	}
	return parsed.Scheme + "://" + parsed.Host
}

// automationTarget maps the wire input onto the chain target.
func automationTarget(input mediamcp.RunAutomationInput, projectID string) automation.Target {
	target := automation.Target{
		ProjectID:  projectID,
		Screenplay: input.ScreenplayDocumentID,
		Catalog:    input.Catalog,
	}
	for _, entity := range input.Entities {
		target.Entities = append(target.Entities, automation.Entity{
			Category:            entity.Category,
			ReferenceSectionIDs: entity.ReferenceSectionIDs,
			DocumentID:          entity.DocumentID,
			SectionID:           entity.SectionID,
			Title:               entity.Title,
			Prompt:              entity.Prompt,
		})
	}
	for _, shot := range input.Shots {
		target.Shots = append(target.Shots, automation.Shot{
			DocumentID:          shot.DocumentID,
			SectionID:           shot.SectionID,
			ShotNumber:          shot.ShotNumber,
			Title:               shot.Title,
			Prompt:              shot.Prompt,
			ReferenceSectionIDs: shot.ReferenceSectionIDs,
		})
	}
	return target
}
