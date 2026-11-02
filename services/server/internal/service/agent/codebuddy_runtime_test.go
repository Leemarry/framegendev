package agent

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func writeCLIEntry(t *testing.T, path string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("#!/usr/bin/env node\n"), 0700); err != nil {
		t.Fatal(err)
	}
}

func isolateCLIPaths(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	for _, key := range []string{"PATH", "APPDATA", "LOCALAPPDATA", "USERPROFILE", "HOME", "ProgramFiles", "ProgramFiles(x86)"} {
		t.Setenv(key, root)
	}
	return root
}

func TestCodeBuddyDiscoveryIndependentOfDeveloperMachine(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("Windows native installation layout")
	}
	root := isolateCLIPaths(t)
	native := filepath.Join(root, "codebuddy", "bin", "codebuddy.exe")
	writeCLIEntry(t, native)
	// Packaged applications always have an agents directory, which must not
	// mask a separately installed CLI when that package is absent.
	result := resolveCodeBuddy(t.TempDir(), "")
	if result.err != nil {
		t.Fatal(result.err)
	}
	assertArgv(t, result.argv, []string{native, "--acp"})
}

func TestCodeBuddyExplicitMissingPathDoesNotUseAnotherInstallation(t *testing.T) {
	root := isolateCLIPaths(t)
	selected := filepath.Join(root, "missing.exe")
	result := resolveCodeBuddy(t.TempDir(), selected)
	if result.err == nil {
		t.Fatal("missing override must fail")
	}
	assertArgv(t, result.argv, []string{selected, "--acp"})
}

func TestCodeBuddyRejectsDesktopLiteBundle(t *testing.T) {
	path := filepath.Join(t.TempDir(), "WorkBuddy", "resources", "app.asar.unpacked", "cli", "bin", "codebuddy")
	writeCLIEntry(t, path)
	if result := resolveCodeBuddy("", path); result.err == nil || !strings.Contains(result.err.Error(), "精简包") {
		t.Fatalf("result=%+v", result)
	}
}

func TestCodeBuddyNPMWrapperResolvesScriptInsteadOfShell(t *testing.T) {
	root := isolateCLIPaths(t)
	wrapper := filepath.Join(root, "npm tools", "codebuddy.cmd")
	script := filepath.Join(filepath.Dir(wrapper), "node_modules", "@tencent-ai", "codebuddy-code", "bin", "codebuddy")
	writeCLIEntry(t, wrapper)
	writeCLIEntry(t, script)
	result := resolveCodeBuddy("", wrapper)
	assertArgv(t, result.argv, []string{"node", script, "--acp"})
	if result.err == nil || !strings.Contains(result.err.Error(), "Node.js") {
		t.Fatalf("missing Node not diagnosed: %+v", result)
	}
}

func TestCodeBuddyBrokenManifestDoesNotFallThrough(t *testing.T) {
	root := isolateCLIPaths(t)
	manifest := filepath.Join(root, "codebuddy", "agent.json")
	writeCLIEntry(t, manifest)
	result := resolveCodeBuddy(root, "")
	if result.err == nil || !strings.Contains(result.err.Error(), "parsing") {
		t.Fatalf("result=%+v", result)
	}
}

func TestCodeBuddyEmptyUserEnvironmentDoesNotSearchWorkingDirectory(t *testing.T) {
	root := isolateCLIPaths(t)
	t.Chdir(root)
	t.Setenv("LOCALAPPDATA", "")
	t.Setenv("APPDATA", "")
	writeCLIEntry(t, filepath.Join(root, "codebuddy", "bin", "codebuddy.exe"))
	if result := resolveCodeBuddy("", ""); result.err == nil {
		t.Fatal("relative working-directory file mistaken for an installed CLI")
	}
}

type pathTestStore struct {
	values map[string]string
	fail   bool
}

func (s *pathTestStore) GetAppSetting(key string) (string, bool, error) {
	v, ok := s.values[key]
	return v, ok, nil
}
func (s *pathTestStore) SetAppSetting(key, value string) error {
	if s.fail {
		return os.ErrPermission
	}
	s.values[key] = value
	return nil
}

func TestBackendPathsPersistAndFailWithoutChangingRuntime(t *testing.T) {
	repo := &pathTestStore{values: map[string]string{}}
	service := NewAgentBackendService("")
	if err := service.ConfigurePathStore(repo); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "dsh.cmd")
	writeCLIEntry(t, path)
	if err := service.SavePath("dsh", path); err != nil {
		t.Fatal(err)
	}
	restored := NewAgentBackendService("")
	if err := restored.ConfigurePathStore(repo); err != nil {
		t.Fatal(err)
	}
	if restored.DSHCommand() != path {
		t.Fatal("path did not survive restart")
	}
	repo.fail = true
	if err := restored.SavePath("dsh", ""); err == nil {
		t.Fatal("disk failure hidden")
	}
	if restored.DSHCommand() != path {
		t.Fatal("failed save changed runtime")
	}
	repo.fail = false
	if err := restored.SavePath("dsh", ""); err != nil {
		t.Fatal(err)
	}
	if restored.DSHCommand() != "" {
		t.Fatal("auto discovery not restored")
	}
}

func TestResolveAgentInstallationDirectories(t *testing.T) {
	for _, test := range []struct{ id, relative string }{{"codebuddy", "bin/codebuddy.exe"}, {"dsh", "resources/runtime/cli/bin/dsh.cmd"}} {
		t.Run(test.id, func(t *testing.T) {
			root := t.TempDir()
			entry := filepath.Join(root, filepath.FromSlash(test.relative))
			writeCLIEntry(t, entry)
			actual, err := resolveBackendPath(test.id, root)
			if err != nil || actual != entry {
				t.Fatalf("resolved %q, %v; want %q", actual, err, entry)
			}
		})
	}
	root := t.TempDir()
	writeCLIEntry(t, filepath.Join(root, "resources", "app.asar.unpacked", "cli", "bin", "codebuddy"))
	if _, err := resolveBackendPath("codebuddy", root); err == nil {
		t.Fatal("desktop lite bundle accepted as standalone CLI")
	}
}

func TestInstallationDirectoryPrefersNPMWindowsLauncher(t *testing.T) {
	root := t.TempDir()
	writeCLIEntry(t, filepath.Join(root, "codebuddy"))
	writeCLIEntry(t, filepath.Join(root, "codebuddy.cmd"))
	entry := filepath.Join(root, "node_modules", "@tencent-ai", "codebuddy-code", "bin", "codebuddy")
	writeCLIEntry(t, entry)
	actual, err := resolveBackendPath("codebuddy", root)
	if err != nil || actual != entry {
		t.Fatalf("selected npm shell shim instead of script: %q %v", actual, err)
	}
}
