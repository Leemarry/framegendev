package agent

import (
	"os"
	"path/filepath"
	"testing"
)

func TestDSHPackagedAdapterWorksAfterMovingApplication(t *testing.T) {
	root := isolateCLIPaths(t)
	t.Chdir(root)
	first := filepath.Join(root, "first install", "agents")
	entry := filepath.Join(first, "dsh", "dsh-acp.exe")
	writeCLIEntry(t, entry)
	manifest := filepath.Join(first, "dsh", "agent.json")
	if err := os.WriteFile(manifest, []byte(`{"id":"dsh","bin":"dsh-acp.exe","args":[]}`), 0600); err != nil {
		t.Fatal(err)
	}
	moved := filepath.Join(root, "moved application", "agents")
	if err := os.MkdirAll(filepath.Dir(moved), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(first, moved); err != nil {
		t.Fatal(err)
	}
	result := resolveDSHAdapter(moved)
	if result.err != nil {
		t.Fatal(result.err)
	}
	assertArgv(t, result.argv, []string{filepath.Join(moved, "dsh", "dsh-acp.exe")})
	if err := os.Remove(filepath.Join(moved, "dsh", "dsh-acp.exe")); err != nil {
		t.Fatal(err)
	}
	if result := resolveDSHAdapter(moved); result.err == nil {
		t.Fatal("missing bundled adapter must fail")
	}
}

func TestDSHMissingAdapterIsDiagnosedWithoutDeveloperTools(t *testing.T) {
	root := isolateCLIPaths(t)
	t.Chdir(root)
	if result := resolveDSHAdapter(filepath.Join(root, "agents")); result.err == nil {
		t.Fatal("missing adapter accepted")
	}
}

func TestDevelopmentAdapterCopyFollowsBuildAndUserDirectory(t *testing.T) {
	root := t.TempDir()
	t.Setenv("LOCALAPPDATA", filepath.Join(root, "user cache"))
	t.Setenv("XDG_CACHE_HOME", filepath.Join(root, "user cache"))
	source := filepath.Join(root, "dsh-acp.exe")
	if err := os.WriteFile(source, []byte("build one"), 0600); err != nil {
		t.Fatal(err)
	}
	first, err := installDevelopmentAdapter(source)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(source, []byte("build two"), 0600); err != nil {
		t.Fatal(err)
	}
	second, err := installDevelopmentAdapter(source)
	if err != nil {
		t.Fatal(err)
	}
	if first == second {
		t.Fatal("new build reused running binary path")
	}
	old, err := os.ReadFile(first)
	if err != nil || string(old) != "build one" {
		t.Fatalf("running copy changed: %q %v", old, err)
	}
	data, err := os.ReadFile(second)
	if err != nil || string(data) != "build two" {
		t.Fatalf("new copy incorrect: %q %v", data, err)
	}
}
