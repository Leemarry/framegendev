package agent

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestAgentBackendServiceDefaultsToCodex(t *testing.T) {
	store := NewAgentBackendService("")

	payload := store.ListBackends()
	if payload.ActiveID != "codex" {
		t.Fatalf("ActiveID = %q, want codex", payload.ActiveID)
	}
	if len(payload.Backends) != 3 {
		t.Fatalf("len(Backends) = %d, want 3", len(payload.Backends))
	}
	if command := store.ActiveCommand(); command != "codex app-server" {
		t.Fatalf("ActiveCommand() = %q, want codex app-server", command)
	}
	assertArgv(t, store.ActiveArgv(), []string{"codex", "app-server"})
}

func TestAgentBackendServiceMatchesInitialBuiltinCommand(t *testing.T) {
	store := NewAgentBackendService("  opencode   acp  ")

	payload := store.ListBackends()
	if payload.ActiveID != "opencode" {
		t.Fatalf("ActiveID = %q, want opencode", payload.ActiveID)
	}
	if command := store.ActiveCommand(); command != "opencode acp" {
		t.Fatalf("ActiveCommand() = %q, want opencode command", command)
	}
	assertArgv(t, store.ActiveArgv(), []string{"opencode", "acp"})
}

func TestAgentBackendServiceExposesDeepSeekHarnessBackend(t *testing.T) {
	store := NewAgentBackendService("dsh-acp")

	payload := store.ListBackends()
	if payload.ActiveID != "dsh" {
		t.Fatalf("ActiveID = %q, want dsh", payload.ActiveID)
	}
	if command := store.ActiveCommand(); command != "dsh-acp" {
		t.Fatalf("ActiveCommand() = %q, want dsh-acp", command)
	}
	assertArgv(t, store.ActiveArgv(), []string{"dsh-acp"})

	var found bool
	for _, backend := range payload.Backends {
		if backend.ID != "dsh" {
			continue
		}
		found = true
		if !backend.IsBuiltin {
			t.Fatal("dsh backend should be builtin so it appears without extra configuration")
		}
		if backend.Name != "DeepSeek Harness" {
			t.Fatalf("Name = %q, want DeepSeek Harness", backend.Name)
		}
	}
	if !found {
		t.Fatal("dsh backend is missing from the builtin list")
	}
}

func TestAgentBackendServiceKeepsCustomInitialCommand(t *testing.T) {
	store := NewAgentBackendService("custom-acp --profile local")

	payload := store.ListBackends()
	if payload.ActiveID != "custom" {
		t.Fatalf("ActiveID = %q, want custom", payload.ActiveID)
	}
	if len(payload.Backends) != 4 {
		t.Fatalf("len(Backends) = %d, want 4 (three builtins plus the custom command)", len(payload.Backends))
	}
	if command := store.ActiveCommand(); command != "custom-acp --profile local" {
		t.Fatalf("ActiveCommand() = %q, want custom command", command)
	}
	assertArgv(t, store.ActiveArgv(), []string{"custom-acp", "--profile", "local"})
}

func TestAgentBackendServiceUsesInitialActiveBackendID(t *testing.T) {
	store := NewAgentBackendServiceWithBinDir("", "", "opencode")

	payload := store.ListBackends()
	if payload.ActiveID != "opencode" {
		t.Fatalf("ActiveID = %q, want opencode", payload.ActiveID)
	}
	assertArgv(t, store.ActiveArgv(), []string{"opencode", "acp"})
}

func TestAgentBackendServiceFallsBackWhenManifestMissing(t *testing.T) {
	binDir := filepath.Join(t.TempDir(), "agent dist")
	store := NewAgentBackendServiceWithBinDir("", binDir, "opencode")

	assertArgv(t, store.ActiveArgv(), []string{"opencode", "acp"})
}

func TestAgentBackendServiceReadsVendoredManifest(t *testing.T) {
	binDir := filepath.Join(t.TempDir(), "agent dist")
	agentDir := filepath.Join(binDir, "opencode")
	if err := os.MkdirAll(agentDir, 0o755); err != nil {
		t.Fatalf("MkdirAll() error = %v", err)
	}
	manifest := `{"id":"opencode","bin":"opencode","args":["acp"],"version":"v1.2.3"}`
	if err := os.WriteFile(filepath.Join(agentDir, "agent.json"), []byte(manifest), 0o644); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	store := NewAgentBackendServiceWithBinDir("", binDir, "opencode")

	assertArgv(t, store.ActiveArgv(), []string{filepath.Join(binDir, "opencode", "opencode"), "acp"})
}

func TestAgentBackendServiceReadsManifestWithUTF8BOM(t *testing.T) {
	binDir := filepath.Join(t.TempDir(), "agent dist")
	agentDir := filepath.Join(binDir, "dsh")
	if err := os.MkdirAll(agentDir, 0o755); err != nil {
		t.Fatalf("MkdirAll() error = %v", err)
	}
	// PowerShell 的 Set-Content -Encoding utf8 会写出 BOM；不加处理时
	// json.Unmarshal 失败，调用方退回裸命令名导致 "executable file not found in %PATH%"。
	manifest := "\uFEFF" + `{"id":"dsh","bin":"dsh-acp.exe","args":[],"version":"0.1.0"}`
	if err := os.WriteFile(filepath.Join(agentDir, "agent.json"), []byte(manifest), 0o644); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	store := NewAgentBackendServiceWithBinDir("", binDir, "dsh")

	assertArgv(t, store.ActiveArgv(), []string{filepath.Join(binDir, "dsh", "dsh-acp.exe")})
}

func TestAgentBackendServiceIgnoresLegacyCodexManifest(t *testing.T) {
	binDir := filepath.Join(t.TempDir(), "agent dist")
	agentDir := filepath.Join(binDir, "codex")
	if err := os.MkdirAll(agentDir, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(agentDir, "agent.json"), []byte("{\"id\":\"codex\",\"bin\":\"old-codex-acp\",\"args\":[],\"version\":\"0.144\"}"), 0600); err != nil {
		t.Fatal(err)
	}
	store := NewAgentBackendServiceWithBinDir("codex-acp", binDir, "codex")
	assertArgv(t, store.ActiveArgv(), []string{"codex", "app-server"})
}

func TestLoadAgentManifestRejectsEscapingCodexPath(t *testing.T) {
	binDir := t.TempDir()
	agentDir := filepath.Join(binDir, "codex")
	if err := os.MkdirAll(agentDir, 0o755); err != nil {
		t.Fatalf("MkdirAll() error = %v", err)
	}
	manifest := `{"id":"codex","bin":"codex-acp","args":[],"version":"1.1.2","codexBin":"../codex"}`
	if err := os.WriteFile(filepath.Join(agentDir, "agent.json"), []byte(manifest), 0o644); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	if _, err := loadAgentManifest(binDir, "codex"); err == nil {
		t.Fatal("loadAgentManifest() error = nil, want escaping path rejection")
	}
}

func assertArgv(t *testing.T, got []string, want []string) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("ActiveArgv() = %#v, want %#v", got, want)
	}
}
