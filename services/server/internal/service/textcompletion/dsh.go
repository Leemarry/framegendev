package textcompletion

import (
	"context"
	"fmt"
	"os"
	"strings"

	"github.com/mediago-dev/mediago-drama/services/server/internal/service/dshacp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/prompttemplates"
)

// dshUtilityFallback mirrors the codex contract for the case where the harness
// turn has to run before any template store is wired.
const dshUtilityFallback = codexUtilityInstructions

// DSHBackend runs one isolated text-only turn through the local DeepSeek Harness.
//
// Unlike Codex, the harness CLI has no developer-instruction channel, so the
// utility contract travels inline in front of the task text — the same thing
// the agent adapter does for its own system prompts.
type DSHBackend struct {
	runner  dshacp.CommandRunner
	cwd     string
	resolve routeResolver
}

// routeResolver picks the provider route and model one turn runs with.
type routeResolver func(context.Context) (string, string, error)

// NewDSHBackend creates a DeepSeek Harness backed text executor.
func NewDSHBackend(runner dshacp.CommandRunner, cwd string) *DSHBackend {
	return &DSHBackend{
		runner: runner,
		cwd:    strings.TrimSpace(cwd),
		resolve: func(ctx context.Context) (string, string, error) {
			return dshacp.TextRoute(ctx, runner)
		},
	}
}

// Complete executes one headless harness turn and returns its final text.
func (backend *DSHBackend) Complete(ctx context.Context, request Request) (Result, error) {
	if len(request.ReferenceURLs) > 0 {
		return Result{}, fmt.Errorf("%w: DeepSeek Harness", ErrImageInputUnsupported)
	}
	if backend == nil || backend.runner == nil {
		return Result{}, fmt.Errorf("%w: DeepSeek Harness launcher is not configured", ErrUnavailable)
	}
	prompt := strings.TrimSpace(request.Prompt)
	if prompt == "" {
		return Result{}, fmt.Errorf("prompt is required")
	}

	task := prompttemplates.ResolveContent(context.Background(), utilityTemplateID, dshUtilityFallback)
	if instruction := strings.TrimSpace(request.SystemInstruction); instruction != "" {
		task += "\n\n" + instruction
	}
	task += "\n\n" + prompt

	// A throwaway cwd keeps a utility turn from landing anywhere near the
	// user's project even if the profile enables file tools.
	workingDir := backend.cwd
	if tempDir, err := os.MkdirTemp("", "mediago-dsh-text-"); err == nil {
		workingDir = tempDir
		defer os.RemoveAll(tempDir)
	}

	var streamed strings.Builder
	finalText := ""

	// The profile's default route may have no credential while another route is
	// fine, so the turn names the route it can actually authenticate with.
	route, model := "", ""
	if backend.resolve != nil {
		var err error
		route, model, err = backend.resolve(ctx)
		if err != nil {
			return Result{}, err
		}
	}
	if override := strings.TrimSpace(request.Model); override != "" {
		if selectedProvider, selectedModel, qualified := strings.Cut(override, "/"); qualified {
			route, model = selectedProvider, selectedModel
		} else {
			model = override
		}
	}

	_, err := backend.runner.Run(ctx, dshacp.RunRequest{
		Cwd:           workingDir,
		Task:          task,
		Model:         model,
		ModelProvider: route,
	}, func(event dshacp.Event) error {
		switch event.Type {
		case dshacp.EventTypeText:
			streamed.WriteString(event.Text)
		case dshacp.EventTypeFinal:
			// The final event repeats the whole answer when the profile emits
			// one; prefer it so accumulated deltas never leak reasoning text.
			if text := strings.TrimSpace(event.Text); text != "" {
				finalText = event.Text
			}
		}
		return nil
	})
	if err != nil {
		return Result{}, fmt.Errorf("running DeepSeek Harness text turn: %w", err)
	}

	text := strings.TrimSpace(finalText)
	if text == "" {
		text = strings.TrimSpace(streamed.String())
	}
	if text == "" {
		return Result{}, fmt.Errorf("DeepSeek Harness text turn completed without text")
	}
	// Without an explicit override the profile's own default model runs; the
	// harness never reports it back, so stay empty rather than guess a name.
	return Result{Text: text, Executor: ExecutorDSH, Model: strings.TrimSpace(request.Model)}, nil
}
