package document

import (
	"sync"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
)

// documentHistoryWriter records document snapshots off the request path.
//
// Explicit edits keep their own synchronous commit — per-edit history
// granularity is the point of the feature — so this queue only carries
// workspace syncs. Requests coalesce per project, which is the right meaning for
// a burst of filesystem events: one burst, one snapshot.
type documentHistoryWriter struct {
	store *Service

	mu       sync.Mutex
	pending  map[string]documentHistoryRequest
	inFlight map[string]chan struct{}
	notify   chan struct{}
	stopCh   chan struct{}
	started  bool
	stopped  bool
	done     chan struct{}
}

func newDocumentHistoryWriter(store *Service) *documentHistoryWriter {
	return &documentHistoryWriter{
		store:    store,
		pending:  map[string]documentHistoryRequest{},
		inFlight: map[string]chan struct{}{},
		notify:   make(chan struct{}, 1),
		stopCh:   make(chan struct{}),
		done:     make(chan struct{}),
	}
}

// enqueue schedules a snapshot commit for the project, replacing any request
// already waiting for it. It never blocks, so callers may hold the store mutex.
func (writer *documentHistoryWriter) enqueue(request documentHistoryRequest) {
	writer.mu.Lock()
	if writer.stopped {
		writer.mu.Unlock()
		return
	}
	writer.pending[request.projectID] = request
	start := !writer.started
	writer.started = true
	writer.mu.Unlock()

	if start {
		go writer.loop()
	}
	select {
	case writer.notify <- struct{}{}:
	default:
		// A wake-up is already pending; the loop drains everything queued.
	}
}

// flush commits whatever is queued for one project, in the caller's goroutine,
// and waits for a commit the worker is already running for it.
//
// Waiting on the in-flight commit matters: without it a reader could race the
// worker and answer with the snapshot from before the write it just observed.
func (writer *documentHistoryWriter) flush(projectID string) {
	projectID = domain.CleanProjectID(projectID)
	for {
		writer.mu.Lock()
		request, queued := writer.pending[projectID]
		if queued {
			delete(writer.pending, projectID)
		}
		running := writer.inFlight[projectID]
		writer.mu.Unlock()

		if queued {
			writer.commitTracked(request)
			continue
		}
		if running == nil {
			return
		}
		<-running
	}
}

// flushAll commits every queued request, in the caller's goroutine.
func (writer *documentHistoryWriter) flushAll() {
	for {
		writer.mu.Lock()
		batch := writer.pending
		writer.pending = map[string]documentHistoryRequest{}
		writer.mu.Unlock()
		if len(batch) == 0 {
			return
		}
		for _, request := range batch {
			writer.commitTracked(request)
		}
	}
}

// stop shuts the worker down after the commit it is currently running.
func (writer *documentHistoryWriter) stop() {
	writer.mu.Lock()
	alreadyStopped := writer.stopped
	writer.stopped = true
	started := writer.started
	writer.mu.Unlock()
	if alreadyStopped {
		return
	}
	if started {
		close(writer.stopCh)
		<-writer.done
		return
	}
	close(writer.stopCh)
	close(writer.done)
}

func (writer *documentHistoryWriter) loop() {
	defer close(writer.done)
	for {
		select {
		case <-writer.stopCh:
			return
		case <-writer.notify:
			writer.drain()
		}
	}
}

func (writer *documentHistoryWriter) drain() {
	for {
		writer.mu.Lock()
		if writer.stopped || len(writer.pending) == 0 {
			writer.mu.Unlock()
			return
		}
		batch := writer.pending
		writer.pending = make(map[string]documentHistoryRequest, len(batch))
		writer.mu.Unlock()

		for _, request := range batch {
			writer.commitTracked(request)
		}
	}
}

// commitTracked publishes the commit as in flight so readers waiting in flush
// see it instead of reading the repository mid-commit.
func (writer *documentHistoryWriter) commitTracked(request documentHistoryRequest) {
	done := make(chan struct{})
	writer.mu.Lock()
	writer.inFlight[request.projectID] = done
	writer.mu.Unlock()

	writer.store.commitDocumentHistory(request)

	writer.mu.Lock()
	if writer.inFlight[request.projectID] == done {
		delete(writer.inFlight, request.projectID)
	}
	writer.mu.Unlock()
	close(done)
}
