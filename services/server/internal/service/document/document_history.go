package document

import (
	"log/slog"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/documenthistory"
)

// documentHistoryRequest is a snapshot commit whose paths are already resolved.
//
// Resolving them up front keeps the background writer away from store state and
// the workspace database: it only ever touches the filesystem.
type documentHistoryRequest struct {
	projectID  string
	projectDir string
	workDir    string
}

// recordDocumentHistory commits the current snapshot synchronously.
//
// Explicit edits use it: the version a user just saved must be in the history
// list immediately.
func (store *Service) recordDocumentHistory(projectID string) {
	request, ok := store.documentHistoryRequest(projectID)
	if !ok {
		return
	}
	store.commitDocumentHistory(request)
}

// enqueueDocumentHistory commits the current snapshot in the background.
//
// Workspace syncs use it. A warm commit costs ~30ms, but the first commit of a
// project has to hash and objectify every tracked file — 5.4s for 200 documents
// — and running that while the store mutex is held blocks every other request.
func (store *Service) enqueueDocumentHistory(projectID string) {
	request, ok := store.documentHistoryRequest(projectID)
	if !ok {
		return
	}
	if store.historyWriter == nil {
		return
	}
	store.historyWriter.enqueue(request)
}

// flushDocumentHistory commits any snapshot still queued for the project, in the
// caller's goroutine.
//
// History reads call it so a snapshot produced by the watcher is visible as soon
// as somebody opens the history panel.
func (store *Service) flushDocumentHistory(projectID string) {
	if store == nil || store.history == nil || store.historyWriter == nil {
		return
	}
	store.historyWriter.flush(projectID)
}

// CloseDocumentHistory commits every queued snapshot and stops the background
// writer. Call it on shutdown: a dropped request is not lost data (the working
// tree stays dirty and the next sync picks it up), but committing it now keeps
// the history complete across restarts.
func (store *Service) CloseDocumentHistory() {
	if store == nil || store.historyWriter == nil {
		return
	}
	store.historyWriter.flushAll()
	store.historyWriter.stop()
}

// closeDocumentHistory stops the background writer without flushing. Tests use
// it: their directories are about to disappear.
func (store *Service) closeDocumentHistory() {
	if store == nil || store.historyWriter == nil {
		return
	}
	store.historyWriter.stop()
}

func (store *Service) documentHistoryRequest(projectID string) (documentHistoryRequest, bool) {
	if store == nil || store.history == nil {
		return documentHistoryRequest{}, false
	}
	projectID = domain.CleanProjectID(projectID)
	if projectID == "" {
		return documentHistoryRequest{}, false
	}
	projectDir := store.projectDir(projectID)
	workDir := store.documentsDir(projectID)
	if projectDir == "" || workDir == "" {
		return documentHistoryRequest{}, false
	}
	return documentHistoryRequest{projectID: projectID, projectDir: projectDir, workDir: workDir}, true
}

func (store *Service) commitDocumentHistory(request documentHistoryRequest) {
	history := store.history
	if history == nil {
		return
	}
	hash, err := history.CommitProjectDocuments(documenthistory.CommitRequest{
		ProjectID:  request.projectID,
		ProjectDir: request.projectDir,
		WorkDir:    request.workDir,
	})
	if err != nil {
		slog.Warn("recording document history failed", "project_id", request.projectID, "error", err)
		return
	}
	if hash != "" {
		slog.Debug("document history recorded", "project_id", request.projectID, "commit", hash)
	}
}
