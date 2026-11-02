package agent

import (
	"fmt"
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
	if len(payload.Backends) != 4 {
		t.Fatalf("len(Backends) = %d, want 4", len(payload.Backends))
	}
	if command := store.ActiveCommand(); command != "codex app-server" {
		t.Fatalf("ActiveCommand() = %q, want codex app-server", command)
	}
	assertArgv(t, store.ActiveArgv(), []string{"codex", "app-server"})
}

func TestAgentBackendServiceMatchesInitialBuiltinCommand(t *testing.T) {
	store := NewAgentBackendService("opencode acp")
	if store.ActiveBackendID() != "opencode" {
		t.Fatal("OpenCode must remain available for configured API suppliers")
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
	if len(payload.Backends) != 5 {
		t.Fatalf("len(Backends) = %d, want 5 (four builtins plus the custom command)", len(payload.Backends))
	}
	if command := store.ActiveCommand(); command != "custom-acp --profile local" {
		t.Fatalf("ActiveCommand() = %q, want custom command", command)
	}
	assertArgv(t, store.ActiveArgv(), []string{"custom-acp", "--profile", "local"})
}

func TestCodeBuddyBackendUsesInstalledCLI(t *testing.T) {
	binDir := t.TempDir()
	cli := filepath.Join(binDir, "codebuddy", "node_modules", "@tencent-ai", "codebuddy-code", "bin", "codebuddy")
	if err := os.MkdirAll(filepath.Dir(cli), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(cli, []byte("test"), 0o600); err != nil {
		t.Fatal(err)
	}
	store := NewAgentBackendServiceWithBinDir("", binDir, "codebuddy")
	argv := store.ActiveArgv()
	assertArgv(t, argv, []string{"node", cli, "--acp"})
}

func TestCodeBuddyBackendHonorsExplicitDiscoveredPath(t *testing.T) {
	cli := filepath.Join(t.TempDir(), "codebuddy.js")
	if err := os.WriteFile(cli, []byte("test"), 0o600); err != nil {
		t.Fatal(err)
	}
	store := NewAgentBackendServiceWithBinDir("", "", "codebuddy")
	store.SetCodeBuddyPath(cli)
	id, argv, _ := store.ActiveRuntime()
	if id != "codebuddy" || len(argv) != 3 || argv[1] != cli || argv[2] != "--acp" {
		t.Fatalf("discovered CodeBuddy runtime = %q %#v", id, argv)
	}
}

func TestCodeBuddyBackendHonorsAgentManifest(t *testing.T) {
	binDir := t.TempDir()
	dir := filepath.Join(binDir, "codebuddy")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "agent.json"), []byte(`{"id":"codebuddy","bin":"codebuddy.exe","args":["--acp"]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	store := NewAgentBackendServiceWithBinDir("", binDir, "codebuddy")
	assertArgv(t, store.ActiveArgv(), []string{filepath.Join(dir, "codebuddy.exe"), "--acp"})
}

func TestActiveRuntimeReturnsBackendAndArgvTogether(t *testing.T) {
	store := NewAgentBackendServiceWithBinDir("", "", "codebuddy")
	store.SetCodeBuddyPath(filepath.Join(t.TempDir(), "codebuddy.js"))
	id, argv, _ := store.ActiveRuntime()
	if err := store.SetActive("dsh"); err != nil {
		t.Fatal(err)
	}
	if id != "codebuddy" || len(argv) != 3 || filepath.Base(argv[1]) != "codebuddy.js" {
		t.Fatalf("captured snapshot = %q %#v", id, argv)
	}
	id, argv, _ = store.ActiveRuntime()
	if id != "dsh" || len(argv) != 1 || argv[0] != "dsh-acp" {
		t.Fatalf("new snapshot = %q %#v", id, argv)
	}
}

func TestActiveRuntimeRemainsConsistentDuringSwitches(t *testing.T) {
	store := NewAgentBackendServiceWithBinDir("", "", "codebuddy")
	store.SetCodeBuddyPath(filepath.Join(t.TempDir(), "codebuddy.js"))
	done := make(chan struct{})
	go func() {
		defer close(done)
		for i := 0; i < 1000; i++ {
			if err := store.SetActive("dsh"); err != nil {
				t.Errorf("selecting DSH: %v", err)
				return
			}
			if err := store.SetActive("codebuddy"); err != nil {
				t.Errorf("selecting CodeBuddy: %v", err)
				return
			}
		}
	}()
	for i := 0; i < 1000; i++ {
		id, argv, _ := store.ActiveRuntime()
		switch id {
		case "dsh":
			if len(argv) != 1 || argv[0] != "dsh-acp" {
				t.Errorf("mismatched DSH snapshot: %#v", argv)
			}
		case "codebuddy":
			if len(argv) != 3 || filepath.Base(argv[1]) != "codebuddy.js" {
				t.Errorf("mismatched CodeBuddy snapshot: %#v", argv)
			}
		default:
			t.Errorf("unexpected backend %q", id)
		}
	}
	<-done
}

func TestAgentBackendServiceUsesInitialActiveBackendID(t *testing.T) {
	store := NewAgentBackendServiceWithBinDir("", "", "opencode")

	payload := store.ListBackends()
	if payload.ActiveID != "opencode" {
		t.Fatalf("ActiveID = %q", payload.ActiveID)
	}
	assertArgv(t, store.ActiveArgv(), []string{"opencode", "acp"})
}

func TestAgentBackendServiceFallsBackWhenManifestMissing(t *testing.T) {
	binDir := filepath.Join(t.TempDir(), "agent dist")
	store := NewAgentBackendServiceWithBinDir("", binDir, "dsh")

	assertArgv(t, store.ActiveArgv(), []string{"dsh-acp"})
}

func TestAgentBackendServiceReadsVendoredManifest(t *testing.T) {
	binDir := filepath.Join(t.TempDir(), "agent dist")
	agentDir := filepath.Join(binDir, "dsh")
	if err := os.MkdirAll(agentDir, 0o755); err != nil {
		t.Fatalf("MkdirAll() error = %v", err)
	}
	manifest := `{"id":"dsh","bin":"dsh-acp.exe","args":[],"version":"0.1.0"}`
	if err := os.WriteFile(filepath.Join(agentDir, "agent.json"), []byte(manifest), 0o644); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	store := NewAgentBackendServiceWithBinDir("", binDir, "dsh")

	assertArgv(t, store.ActiveArgv(), []string{filepath.Join(binDir, "dsh", "dsh-acp.exe")})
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

func TestBackendSelectionFailureKeepsActiveRuntime(t *testing.T) {
	store := NewAgentBackendService("")
	original := store.ActiveBackendID()
	store.SetActivePersister(func(string) error { return fmt.Errorf("write failed") })
	if err := store.SetActive("codebuddy"); err == nil {
		t.Fatal("persistence failure hidden")
	}
	if store.ActiveBackendID() != original {
		t.Fatal("failed switch changed runtime")
	}
}
