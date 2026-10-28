package agent

import (
	"context"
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
