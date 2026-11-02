// Package textcompletion coordinates internal text-only model work.
package textcompletion

import (
	"context"
	"errors"
	"fmt"
	"strings"
)

// ExecutorType identifies a text execution backend.
type ExecutorType string

const (
	// ExecutorAuto selects a configured generation route before Codex.
	ExecutorAuto ExecutorType = "auto"
	// ExecutorRoute selects a generation text route.
	ExecutorRoute ExecutorType = "route"
	// ExecutorCodex selects the signed-in Codex runtime.
	ExecutorCodex ExecutorType = "codex"
	// ExecutorDSH selects the local DeepSeek Harness agent.
	ExecutorDSH ExecutorType = "dsh"
	// ExecutorCodeBuddy selects the signed-in official CodeBuddy CLI over ACP.
	ExecutorCodeBuddy ExecutorType = "codebuddy"
)

// ErrUnavailable reports that the selected text executor cannot be used.
var ErrUnavailable = errors.New("text executor is unavailable")

// ErrImageInputUnsupported indicates an executor cannot transmit image attachments.
var ErrImageInputUnsupported = errors.New("image input is unsupported by this local executor")

// Request describes one internal text completion.
type Request struct {
	Prompt            string
	SystemInstruction string
	Purpose           string
	Executor          ExecutorType
	RouteID           string
	Model             string
	Params            map[string]any
	ReferenceURLs     []string
}

// Result contains normalized text execution output.
type Result struct {
	Text     string
	Executor ExecutorType
	Model    string
}

// Backend executes a text-only request.
type Backend interface {
	Complete(context.Context, Request) (Result, error)
}

// IsLocalExecutor reports supported local text runtimes.
func IsLocalExecutor(id ExecutorType) bool {
	switch id {
	case ExecutorCodex, ExecutorDSH, ExecutorCodeBuddy:
		return true
	}
	return false
}

// ValidExecutor validates the public executor selector.
func ValidExecutor(id ExecutorType) bool {
	return id == "" || id == ExecutorAuto || id == ExecutorRoute || IsLocalExecutor(id)
}

// ResolveRouteSelection decodes a local-agent catalog route. Existing API routes are unchanged.
func ResolveRouteSelection(executor ExecutorType, routeID, model string) (ExecutorType, string, string, error) {
	if !strings.HasPrefix(routeID, "local-agent/") {
		return executor, routeID, model, nil
	}
	id, selectedModel, _ := strings.Cut(strings.TrimPrefix(routeID, "local-agent/"), "/")
	selected := ExecutorType(id)
	if !IsLocalExecutor(selected) {
		return executor, routeID, model, fmt.Errorf("unknown local agent %q", id)
	}
	if executor != "" && executor != ExecutorAuto && executor != ExecutorRoute && executor != selected {
		return executor, routeID, model, fmt.Errorf("conflicting local agent selection")
	}
	if model == "" {
		model = selectedModel
	}
	return selected, "", model, nil
}
