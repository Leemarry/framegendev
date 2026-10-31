package repository

import (
	"context"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/testutil"
	"path/filepath"
	"testing"
)

func TestNativeBindingPreservesLegacySessionState(t *testing.T) {
	path := filepath.Join(t.TempDir(), "workspace.db")
	db, err := OpenWorkspaceDB(path)
	if err != nil {
		t.Fatal(err)
	}
	testutil.CloseDB(t, db)
	repo := NewAgentSessionRepository(db)
	original := domain.AgentSessionModel{SessionID: "old-session", Title: "existing history", ACPSessionID: "old-acp", ACPInstructionHash: "old-hash", LastMessage: "old reply", Lifecycle: "active"}
	if err = repo.UpsertAgentSession(original); err != nil {
		t.Fatal(err)
	}
	if err = repo.SetCodexSessionState(context.Background(), original.SessionID, "native-thread", "new-fingerprint"); err != nil {
		t.Fatal(err)
	}
	// Transcript writers can hold a pre-bind snapshot and must never reset the binding.
	if err = repo.UpsertAgentSession(original); err != nil {
		t.Fatal(err)
	}
	row, err := repo.GetAgentSession(original.SessionID)
	if err != nil {
		t.Fatal(err)
	}
	if row.CodexThreadID != "native-thread" || row.CodexFingerprint != "new-fingerprint" || row.ACPSessionID != original.ACPSessionID || row.Title != original.Title || row.LastMessage != original.LastMessage {
		t.Fatalf("data changed: %+v", row)
	}
	if err = repo.SetCodexSessionState(context.Background(), "missing", "native", "fp"); err == nil {
		t.Fatal("missing binding silently accepted")
	}
}
