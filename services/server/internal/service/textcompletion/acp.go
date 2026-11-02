package textcompletion

import (
	"context"
	"fmt"
	"strings"
)

// ACPTextRunner is the isolated ACP utility boundary; it owns process cleanup and tool restrictions.
type ACPTextRunner interface {
	Complete(context.Context, string, string) (string, error)
}

type acpImageRunner interface {
	CompleteWithImages(context.Context, string, string, []string) (string, error)
}

// ACPBackend adapts a local ACP runtime to the shared text utility contract.
type ACPBackend struct {
	runner   ACPTextRunner
	executor ExecutorType
}

// NewACPBackend creates a text executor using the supplied local runtime.
func NewACPBackend(executor ExecutorType, runner ACPTextRunner) *ACPBackend {
	return &ACPBackend{runner: runner, executor: executor}
}

// Complete runs the selected model and returns only its final text.
func (backend *ACPBackend) Complete(ctx context.Context, request Request) (Result, error) {
	if backend == nil || backend.runner == nil {
		return Result{}, fmt.Errorf("%w: ACP text runtime is not configured", ErrUnavailable)
	}
	if strings.TrimSpace(request.Prompt) == "" {
		return Result{}, fmt.Errorf("prompt is required")
	}
	task := utilityInstructions() + "\n\n" + request.SystemInstruction + "\n\n" + request.Prompt
	if len(request.ReferenceURLs) > 0 {
		task += "\n\nThis task includes image inputs. Analyze the supplied images; return only text."
	}
	var text string
	var err error
	if len(request.ReferenceURLs) > 0 {
		runner, ok := backend.runner.(acpImageRunner)
		if !ok {
			return Result{}, fmt.Errorf("%w: ACP", ErrImageInputUnsupported)
		}
		text, err = runner.CompleteWithImages(ctx, task, request.Model, request.ReferenceURLs)
	} else {
		text, err = backend.runner.Complete(ctx, task, request.Model)
	}
	if err != nil {
		return Result{}, err
	}
	if strings.TrimSpace(text) == "" {
		return Result{}, fmt.Errorf("text Agent returned no text")
	}
	return Result{Text: text, Executor: backend.executor, Model: request.Model}, nil
}
