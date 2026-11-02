package agent

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestHealthRejectsUnknownBackend(t *testing.T) {
	store := NewAgentBackendService("")

	health := store.Health(context.Background(), "nope")

	if health.State != "error" {
		t.Fatalf("State = %q, want error", health.State)
	}
	if health.Summary != "未配置该后端" {
		t.Fatalf("Summary = %q, want 未配置该后端", health.Summary)
	}
}

func TestCodeBuddyHealthUsesAgentManifest(t *testing.T) {
	binDir := t.TempDir()
	dir := filepath.Join(binDir, "codebuddy")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "agent.json"), []byte(`{"id":"codebuddy","bin":"codebuddy.exe","args":["--acp"]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	store := NewAgentBackendServiceWithBinDir("", binDir, "codebuddy")
	if health := store.Health(context.Background(), "codebuddy"); health.State != "error" {
		t.Fatalf("missing manifest executable: %#v", health)
	}
	if err := os.WriteFile(filepath.Join(dir, "codebuddy.exe"), []byte("test"), 0o600); err != nil {
		t.Fatal(err)
	}
	if health := store.Health(context.Background(), "codebuddy"); health.State != "error" {
		t.Fatalf("manifest executable health: %#v", health)
	}
}

func TestCodeBuddyHealthReportsMissingRuntime(t *testing.T) {
	isolateCLIPaths(t)
	store := NewAgentBackendServiceWithBinDir("", t.TempDir(), "codebuddy")
	health := store.Health(context.Background(), "codebuddy")
	if health.State != "error" || len(health.Checks) != 1 || health.Checks[0].Hint == "" {
		t.Fatalf("missing CodeBuddy runtime: %#v", health)
	}
}

func TestHealthReportsUnsupportedForOtherBackends(t *testing.T) {
	store := NewAgentBackendService("")

	health := store.Health(context.Background(), "codex")

	if health.State != "unsupported" {
		t.Fatalf("State = %q, want unsupported", health.State)
	}
	if health.Summary != "该后端暂不支持自检" {
		t.Fatalf("Summary = %q, want 该后端暂不支持自检", health.Summary)
	}
}

func TestHealthReportsBrokenLauncher(t *testing.T) {
	store := NewAgentBackendService("")
	store.SetDSHConfig(filepath.Join(t.TempDir(), "missing-dsh.cmd"), "headless", t.TempDir())

	health := store.Health(context.Background(), "dsh")

	if health.State != "error" {
		t.Fatalf("State = %q, want error", health.State)
	}
	if len(health.Checks) == 0 {
		t.Fatal("Checks is empty, want at least the launcher check")
	}
	launcher := health.Checks[0]
	if launcher.Name != "启动器" || launcher.Status != "error" {
		t.Fatalf("first check = %#v, want a failing 启动器 check", launcher)
	}
	if !strings.Contains(health.Summary, "启动器") {
		t.Fatalf("Summary = %q, want it to name the failing check", health.Summary)
	}
}

func TestSetDSHConfigIgnoresNilStore(t *testing.T) {
	var store *AgentBackendService
	store.SetDSHConfig("dsh", "headless", "") // must not panic
}
