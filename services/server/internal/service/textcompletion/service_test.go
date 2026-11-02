package textcompletion

import (
	"context"
	"errors"
	"testing"
)

type recordingBackend struct {
	result Result
	err    error
	calls  int
}

func (backend *recordingBackend) Complete(context.Context, Request) (Result, error) {
	backend.calls++
	return backend.result, backend.err
}

func TestServiceSelectsAvailableExecutor(t *testing.T) {
	tests := []struct {
		name           string
		executor       ExecutorType
		routeAvailable bool
		codexAvailable bool
		dshAvailable   bool
		wantText       string
		wantRouteCalls int
		wantCodexCalls int
		wantDSHCalls   int
		wantError      bool
	}{
		{name: "auto prefers route", executor: ExecutorAuto, routeAvailable: true, codexAvailable: true, wantText: "route", wantRouteCalls: 1},
		{name: "auto falls back to codex", executor: ExecutorAuto, codexAvailable: true, wantText: "codex", wantCodexCalls: 1},
		{name: "auto falls back to dsh", executor: ExecutorAuto, dshAvailable: true, wantText: "dsh", wantDSHCalls: 1},
		{name: "auto prefers codex over dsh", executor: ExecutorAuto, codexAvailable: true, dshAvailable: true, wantText: "codex", wantCodexCalls: 1},
		{name: "explicit route", executor: ExecutorRoute, codexAvailable: true, wantText: "route", wantRouteCalls: 1},
		{name: "explicit codex", executor: ExecutorCodex, routeAvailable: true, wantText: "codex", wantCodexCalls: 1},
		{name: "explicit dsh", executor: ExecutorDSH, routeAvailable: true, codexAvailable: true, wantText: "dsh", wantDSHCalls: 1},
		{name: "none available", executor: ExecutorAuto, wantError: true},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			route := &recordingBackend{result: Result{Text: "route", Executor: ExecutorRoute}}
			codex := &recordingBackend{result: Result{Text: "codex", Executor: ExecutorCodex}}
			dsh := &recordingBackend{result: Result{Text: "dsh", Executor: ExecutorDSH}}
			service := NewService(
				route,
				codex,
				func(context.Context, Request) bool { return test.routeAvailable },
				func(context.Context, Request) bool { return test.codexAvailable },
			).UseDSH(dsh, func(context.Context, Request) bool { return test.dshAvailable })
			result, err := service.Complete(context.Background(), Request{Prompt: "prompt", Executor: test.executor})
			if test.wantError {
				if !errors.Is(err, ErrUnavailable) {
					t.Fatalf("Complete() error = %v, want ErrUnavailable", err)
				}
			} else if err != nil || result.Text != test.wantText {
				t.Fatalf("Complete() = %#v, %v", result, err)
			}
			if route.calls != test.wantRouteCalls || codex.calls != test.wantCodexCalls || dsh.calls != test.wantDSHCalls {
				t.Fatalf("calls = route:%d codex:%d dsh:%d", route.calls, codex.calls, dsh.calls)
			}
		})
	}
}

func TestServiceReportsAvailableExecutors(t *testing.T) {
	service := NewService(
		&recordingBackend{},
		&recordingBackend{},
		func(context.Context, Request) bool { return true },
		func(context.Context, Request) bool { return false },
	).UseDSH(&recordingBackend{}, func(context.Context, Request) bool { return true })

	available := service.AvailableExecutors(context.Background())
	want := map[ExecutorType]bool{ExecutorRoute: true, ExecutorCodex: false, ExecutorDSH: true}
	for executor, expected := range want {
		if available[executor] != expected {
			t.Fatalf("AvailableExecutors()[%s] = %v, want %v", executor, available[executor], expected)
		}
	}
}

func TestServiceRequiresExplicitDSHBackend(t *testing.T) {
	service := NewService(&recordingBackend{result: Result{Text: "route"}}, nil, nil, nil)
	if _, err := service.Complete(context.Background(), Request{Prompt: "prompt", Executor: ExecutorDSH}); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("Complete() error = %v, want ErrUnavailable", err)
	}
}

func TestServiceDoesNotRetryFailedRouteThroughCodex(t *testing.T) {
	route := &recordingBackend{err: errors.New("route failed")}
	codex := &recordingBackend{result: Result{Text: "codex"}}
	service := NewService(
		route,
		codex,
		func(context.Context, Request) bool { return true },
		func(context.Context, Request) bool { return true },
	)
	_, err := service.Complete(context.Background(), Request{Prompt: "prompt"})
	if err == nil || route.calls != 1 || codex.calls != 0 {
		t.Fatalf("Complete() error = %v, calls = route:%d codex:%d", err, route.calls, codex.calls)
	}
}

func TestLocalAgentsFollowInstallationAndConfiguration(t *testing.T) {
	for _, installed := range []ExecutorType{"", ExecutorDSH, ExecutorCodeBuddy} {
		t.Run(string(installed), func(t *testing.T) {
			current := installed
			service := NewService(nil, nil, nil, nil)
			for _, id := range []ExecutorType{ExecutorDSH, ExecutorCodeBuddy} {
				service.Register(id, string(id), &recordingBackend{}, func(context.Context, Request) bool { return current == id }, func(context.Context) ([]ModelChoice, error) {
					return []ModelChoice{{ID: "model-from-runtime", Name: "Runtime model"}}, nil
				})
			}
			agents := service.LocalAgents(context.Background())
			if current == "" {
				if len(agents) != 0 {
					t.Fatalf("unexpected agents: %#v", agents)
				}
			} else if len(agents) != 1 || agents[0].ID != current || agents[0].Models[0].ID != "model-from-runtime" {
				t.Fatalf("agents = %#v", agents)
			}
			current = ExecutorCodeBuddy
			agents = service.LocalAgents(context.Background())
			if len(agents) != 1 || agents[0].ID != ExecutorCodeBuddy {
				t.Fatalf("recheck ignored install change: %#v", agents)
			}
		})
	}
}
func TestLocalAgentsHideFailedProtocolProbe(t *testing.T) {
	service := NewService(nil, nil, nil, nil)
	service.Register(ExecutorCodeBuddy, "CodeBuddy", &recordingBackend{}, nil, func(context.Context) ([]ModelChoice, error) { return nil, errors.New("login required") })
	if agents := service.LocalAgents(context.Background()); len(agents) != 0 {
		t.Fatalf("unconfigured agent offered: %#v", agents)
	}
}
func TestLocalRouteSelectionPreservesProviderModel(t *testing.T) {
	executor, route, model, err := ResolveRouteSelection(ExecutorRoute, "local-agent/dsh/relay/model-v4", "")
	if err != nil || executor != ExecutorDSH || route != "" || model != "relay/model-v4" {
		t.Fatalf("selection = %q %q %q %v", executor, route, model, err)
	}
	if _, _, _, err := ResolveRouteSelection(ExecutorCodex, "local-agent/codebuddy/model", ""); err == nil {
		t.Fatal("conflicting selection accepted")
	}
	if _, _, _, err := ResolveRouteSelection(ExecutorRoute, "local-agent/missing/model", ""); err == nil {
		t.Fatal("unknown agent accepted")
	}
}
