package agent

import (
	"errors"
	"strings"
	"testing"
)

func TestAgentBackendServiceSetActiveSwitchesCommand(t *testing.T) {
	store := NewAgentBackendService("")

	if err := store.SetActive("dsh"); err != nil {
		t.Fatalf("SetActive(dsh): %v", err)
	}
	if got := store.ActiveBackendID(); got != "dsh" {
		t.Fatalf("ActiveBackendID() = %q, want dsh", got)
	}
	if got := store.ActiveCommand(); got != "dsh-acp" {
		t.Fatalf("ActiveCommand() = %q, want dsh-acp", got)
	}
	assertArgv(t, store.ActiveArgv(), []string{"dsh-acp"})

	payload := store.ListBackends()
	if payload.ActiveID != "dsh" {
		t.Fatalf("ListBackends().ActiveID = %q, want dsh", payload.ActiveID)
	}
}

func TestAgentBackendServiceSetActiveRejectsUnknownID(t *testing.T) {
	store := NewAgentBackendService("")

	err := store.SetActive("ollama")
	if !errors.Is(err, ErrUnknownAgentBackend) {
		t.Fatalf("err = %v, want ErrUnknownAgentBackend", err)
	}
	if got := store.ActiveBackendID(); got != "codex" {
		t.Fatalf("ActiveBackendID() = %q, want the previous backend to stay active", got)
	}
}

func TestAgentBackendServiceSetActivePersists(t *testing.T) {
	store := NewAgentBackendService("")
	var saved []string
	store.SetActivePersister(func(id string) error {
		saved = append(saved, id)
		return nil
	})

	if err := store.SetActive("dsh"); err != nil {
		t.Fatalf("SetActive(dsh): %v", err)
	}
	if len(saved) != 1 || saved[0] != "dsh" {
		t.Fatalf("persisted = %#v, want [dsh]", saved)
	}

	if err := store.SetActive("ollama"); !errors.Is(err, ErrUnknownAgentBackend) {
		t.Fatalf("err = %v, want ErrUnknownAgentBackend", err)
	}
	if len(saved) != 1 {
		t.Fatalf("persisted = %#v, want no write for a rejected backend", saved)
	}
}

func TestAgentBackendServiceSetActiveReportsPersistFailure(t *testing.T) {
	store := NewAgentBackendService("")
	store.SetActivePersister(func(string) error {
		return errors.New("disk full")
	})

	err := store.SetActive("dsh")
	if err == nil || !strings.Contains(err.Error(), "disk full") {
		t.Fatalf("err = %v, want the persist failure to surface", err)
	}
}

func TestAgentBackendServiceRestoreActiveDoesNotPersist(t *testing.T) {
	store := NewAgentBackendService("")
	called := false
	store.SetActivePersister(func(string) error {
		called = true
		return nil
	})

	if err := store.RestoreActive("dsh"); err != nil {
		t.Fatalf("RestoreActive(dsh): %v", err)
	}
	if got := store.ActiveBackendID(); got != "dsh" {
		t.Fatalf("ActiveBackendID() = %q, want dsh", got)
	}
	if called {
		t.Fatal("RestoreActive must not write the setting back")
	}
}

func TestAgentBackendServiceRestoreActiveIgnoresEmptyValue(t *testing.T) {
	store := NewAgentBackendService("")
	if err := store.RestoreActive("   "); err != nil {
		t.Fatalf("RestoreActive(blank): %v", err)
	}
	if got := store.ActiveBackendID(); got != "codex" {
		t.Fatalf("ActiveBackendID() = %q, want codex", got)
	}
}

func TestAgentBackendServiceRestoreActiveRejectsStaleID(t *testing.T) {
	store := NewAgentBackendService("")
	if err := store.RestoreActive("removed-backend"); !errors.Is(err, ErrUnknownAgentBackend) {
		t.Fatalf("err = %v, want ErrUnknownAgentBackend", err)
	}
	if got := store.ActiveBackendID(); got != "codex" {
		t.Fatalf("ActiveBackendID() = %q, want the default backend", got)
	}
}
