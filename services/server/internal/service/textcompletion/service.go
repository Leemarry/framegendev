package textcompletion

import (
	"context"
	"fmt"
)

// BackendFunc adapts a function to Backend.
type BackendFunc func(context.Context, Request) (Result, error)

// Complete executes the adapted backend function.
func (fn BackendFunc) Complete(ctx context.Context, request Request) (Result, error) {
	return fn(ctx, request)
}

// AvailabilityFunc reports whether a backend is configured before a request starts.
type AvailabilityFunc func(context.Context, Request) bool

// ModelChoice is a model advertised by a local runtime.
type ModelChoice struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// LocalAgent is an installed, configured text executor and its live model choices.
type LocalAgent struct {
	ID     ExecutorType  `json:"id"`
	Name   string        `json:"name"`
	Models []ModelChoice `json:"models"`
}

// CatalogFunc probes a local runtime without making a model request.
type CatalogFunc func(context.Context) ([]ModelChoice, error)
type registration struct {
	backend   Backend
	available AvailabilityFunc
	name      string
	catalog   CatalogFunc
}

// Service coordinates text executors through one ordered registry.
type Service struct {
	backends map[ExecutorType]registration
	order    []ExecutorType
}

// NewService creates a route-first text completion coordinator.
func NewService(route Backend, codex Backend, routeAvailable AvailabilityFunc, codexAvailable AvailabilityFunc) *Service {
	s := &Service{backends: map[ExecutorType]registration{}}
	s.Register(ExecutorRoute, "API", route, routeAvailable, nil)
	s.Register(ExecutorCodex, "Codex", codex, codexAvailable, nil)
	return s
}

// Register adds or replaces an executor during application wiring.
func (s *Service) Register(id ExecutorType, name string, backend Backend, available AvailabilityFunc, catalog CatalogFunc) {
	if s == nil {
		return
	}
	if _, exists := s.backends[id]; !exists {
		s.order = append(s.order, id)
	}
	s.backends[id] = registration{backend, available, name, catalog}
}

// SetCatalog attaches model discovery to an existing executor.
func (s *Service) SetCatalog(id ExecutorType, catalog CatalogFunc) {
	if s == nil {
		return
	}
	entry, ok := s.backends[id]
	if !ok {
		return
	}
	entry.catalog = catalog
	s.backends[id] = entry
}

// UseDSH registers the Harness after the existing fallback executors.
func (s *Service) UseDSH(backend Backend, available AvailabilityFunc) *Service {
	s.Register(ExecutorDSH, "DeepSeek Harness", backend, available, nil)
	return s
}

// Complete executes an explicit selection, or selects by availability before running.
// Runtime failures never trigger a second executor or charge another provider.
func (s *Service) Complete(ctx context.Context, request Request) (Result, error) {
	if s == nil {
		return Result{}, fmt.Errorf("%w: text completion service is nil", ErrUnavailable)
	}
	if request.Executor == "" || request.Executor == ExecutorAuto {
		for _, id := range s.order {
			entry := s.backends[id]
			if entry.ready(ctx, request) {
				request.Executor = id
				return entry.backend.Complete(ctx, request)
			}
		}
		return Result{}, fmt.Errorf("%w: 请配置文本模型或安装并登录本地 Agent", ErrUnavailable)
	}
	entry, ok := s.backends[request.Executor]
	if !ok || entry.backend == nil {
		return Result{}, fmt.Errorf("%w: executor %q is not configured", ErrUnavailable, request.Executor)
	}
	return entry.backend.Complete(ctx, request)
}

// AvailableExecutors reports current availability without retaining stale install state.
func (s *Service) AvailableExecutors(ctx context.Context) map[ExecutorType]bool {
	result := map[ExecutorType]bool{}
	if s != nil {
		for _, id := range s.order {
			result[id] = s.backends[id].ready(ctx, Request{})
		}
	}
	return result
}

// LocalAgents lists only ready local executors, using the same checks as automatic execution.
func (s *Service) LocalAgents(ctx context.Context) []LocalAgent {
	result := []LocalAgent{}
	if s == nil {
		return result
	}
	for _, id := range s.order {
		if !IsLocalExecutor(id) {
			continue
		}
		entry := s.backends[id]
		if !entry.ready(ctx, Request{}) {
			continue
		}
		models := []ModelChoice{}
		if entry.catalog != nil {
			var err error
			models, err = entry.catalog(ctx)
			if err != nil {
				if id != ExecutorCodex {
					continue
				}
				models = nil
			}
		}
		if len(models) == 0 {
			models = []ModelChoice{{ID: "", Name: "当前 Agent 默认模型"}}
		}
		result = append(result, LocalAgent{ID: id, Name: entry.name, Models: models})
	}
	return result
}
func (r registration) ready(ctx context.Context, request Request) bool {
	return r.backend != nil && (r.available == nil || r.available(ctx, request))
}
