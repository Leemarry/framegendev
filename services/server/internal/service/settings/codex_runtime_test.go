package settings

import (
	"context"
	"os"
	"path/filepath"
	"testing"
)

func TestNativeCodexDefaultsToLocalAndLeavesOldChannelsUntouched(t *testing.T) {
	bin, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("CODEX_APP_RUNTIME_CLI_PATH", bin)
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	raw := []byte("model='custom-model'\nmodel_provider='custom'\n[model_providers.custom]\nbase_url='https://example.invalid'\nexperimental_bearer_token='secret-fixture'\nrequires_openai_auth=false\nwire_api='responses'\n")
	if err = os.WriteFile(filepath.Join(home, "config.toml"), raw, 0o600); err != nil {
		t.Fatal(err)
	}
	store := &memoryAppSettingStore{values: map[string]string{codexRelaySettingsKey: "preserved old profile"}}
	s := NewSettingsWithStores(nil, nil, store)
	runtime, err := s.ResolveCodexRuntime(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if runtime.Mode != "local" || runtime.Launch.Home != home || runtime.Source != "desktop" {
		t.Fatalf("wrong source %+v", runtime)
	}
	if store.values[codexRelaySettingsKey] != "preserved old profile" {
		t.Fatal("legacy channel overwritten")
	}
	if _, err = os.Stat(filepath.Join(home, "auth.json")); !os.IsNotExist(err) {
		t.Fatal("auth.json created")
	}
	after, _ := os.ReadFile(filepath.Join(home, "config.toml"))
	if string(after) != string(raw) {
		t.Fatal("local config mutated")
	}
	if _, err = s.SaveCodexRuntimeSettings(CodexRuntimeSettings{Mode: "local", Executable: filepath.Join(home, "missing.exe")}); err != nil {
		t.Fatal(err)
	}
	if _, err = s.ResolveCodexRuntime(context.Background()); err == nil {
		t.Fatal("invalid explicit executable silently fell back")
	}
}

func TestNativeCodexConfigurationFingerprintChangesWithoutCopyingCredentials(t *testing.T) {
	bin, _ := os.Executable()
	t.Setenv("CODEX_APP_RUNTIME_CLI_PATH", bin)
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	s := NewSettingsWithStores(nil, nil, &memoryAppSettingStore{values: map[string]string{}})
	before, err := s.ResolveCodexRuntime(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(home, "config.toml"), []byte("model='next'\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	after, err := s.ResolveCodexRuntime(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if before.Fingerprint == after.Fingerprint {
		t.Fatal("changed config retained stale fingerprint")
	}
}

func TestNativeCodexCorruptSelectionIsNotReset(t *testing.T) {
	store := &memoryAppSettingStore{values: map[string]string{codexRuntimeSettingKey: "broken json"}}
	s := NewSettingsWithStores(nil, nil, store)
	if _, err := s.GetCodexRuntimeSettings(); err == nil {
		t.Fatal("corrupt settings accepted")
	}
	if store.values[codexRuntimeSettingKey] != "broken json" {
		t.Fatal("corrupt data reset")
	}
}
