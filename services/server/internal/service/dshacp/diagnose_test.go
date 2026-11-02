package dshacp

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// TestDiagnoseCheckCredentialsFallsBackInsteadOfFailing pins the behaviour the
// settings page depends on: a profile that keeps a dead relay next to a working
// one must self-check as usable, and say which route it runs with.
func TestDiagnoseCheckCredentialsFallsBackInsteadOfFailing(t *testing.T) {
	home := t.TempDir()
	writeCredentials(t, home, "refs:\n  TOKEN6688_API_KEY: sk-live\n")
	unsetEnv(t, "SUB2API_API_KEY", "TOKEN6688_API_KEY")

	check := checkCredentials(home, ParseCatalog(multiProviderDump))

	if check.Status != CheckOK {
		t.Fatalf("status = %q (%s), want ok: a working route exists", check.Status, check.Detail)
	}
	for _, want := range []string{"token6688", "TOKEN6688_API_KEY：DSH 凭据库", "跳过 sub2api"} {
		if !strings.Contains(check.Detail, want) {
			t.Fatalf("detail = %q, want it to contain %q", check.Detail, want)
		}
	}
}

func TestDiagnoseCheckCredentialsFailsOnlyWhenNoRouteWorks(t *testing.T) {
	home := t.TempDir()
	unsetEnv(t, "SUB2API_API_KEY", "TOKEN6688_API_KEY")

	check := checkCredentials(home, ParseCatalog(multiProviderDump))

	if check.Status != CheckError {
		t.Fatalf("status = %q, want error when every route lacks its key", check.Status)
	}
	// The per-route digest has to name the offending keys, otherwise the user
	// only sees "credential missing" and has to guess which one.
	for _, want := range []string{"sub2api", "SUB2API_API_KEY 缺失", "token6688"} {
		if !strings.Contains(check.Detail, want) {
			t.Fatalf("detail = %q, want it to contain %q", check.Detail, want)
		}
	}
	if !strings.Contains(check.Hint, "SUB2API_API_KEY") || !strings.Contains(check.Hint, "TOKEN6688_API_KEY") {
		t.Fatalf("hint = %q, want both missing keys named", check.Hint)
	}
}

func TestDiagnoseCheckCredentialsPrefersEnvironmentForTheSelectedRoute(t *testing.T) {
	home := t.TempDir()
	writeCredentials(t, home, "refs:\n  SUB2API_API_KEY: sk-from-file\n")
	t.Setenv("SUB2API_API_KEY", "sk-from-env")

	check := checkCredentials(home, ParseCatalog(multiProviderDump))

	if check.Status != CheckOK {
		t.Fatalf("status = %q, want ok", check.Status)
	}
	if !strings.Contains(check.Detail, "SUB2API_API_KEY：环境变量") {
		t.Fatalf("detail = %q, want the environment to be reported as the source", check.Detail)
	}
}

func TestDiagnoseCheckCredentialsWithoutProvidersMap(t *testing.T) {
	// A profile with no `providers:` map authenticates through DSH's built-in
	// routes, which this adapter does not manage; guessing would be wrong.
	check := checkCredentials(t.TempDir(), ParseCatalog("- id: jobs\n  config: {}\n"))

	if check.Status != CheckOK {
		t.Fatalf("status = %q, want ok", check.Status)
	}
}

func TestDiagnoseCheckModelsReportsSelectedRoute(t *testing.T) {
	home := t.TempDir()
	writeCredentials(t, home, "refs:\n  SUB2API_API_KEY: sk-live\n")
	unsetEnv(t, "SUB2API_API_KEY", "TOKEN6688_API_KEY")

	check := checkModels(home, ParseCatalog(multiProviderDump))

	if check.Status != CheckOK {
		t.Fatalf("status = %q, want ok", check.Status)
	}
	// The model list is route-specific, so the detail has to say which route
	// the models came from or the picker is unexplained.
	for _, want := range []string{"deepseek-v4.1-flash", "3 个可选", "provider sub2api"} {
		if !strings.Contains(check.Detail, want) {
			t.Fatalf("detail = %q, want it to contain %q", check.Detail, want)
		}
	}
}

// TestDiagnoseCheckModelsFollowsTheFallbackRoute guards against the picker and
// the run disagreeing: with the default route's key gone, the model list must
// describe the route the turn will actually use, not the dead default.
func TestDiagnoseCheckModelsFollowsTheFallbackRoute(t *testing.T) {
	home := t.TempDir()
	writeCredentials(t, home, "refs:\n  TOKEN6688_API_KEY: sk-live\n")
	unsetEnv(t, "SUB2API_API_KEY", "TOKEN6688_API_KEY")

	check := checkModels(home, ParseCatalog(multiProviderDump))

	if check.Status != CheckOK {
		t.Fatalf("status = %q, want ok", check.Status)
	}
	for _, want := range []string{"provider token6688", "2 个可选"} {
		if !strings.Contains(check.Detail, want) {
			t.Fatalf("detail = %q, want it to contain %q", check.Detail, want)
		}
	}
	if strings.Contains(check.Detail, "provider sub2api") {
		t.Fatalf("detail = %q, must not advertise the dead default route", check.Detail)
	}
}

func TestDiscoverLauncherKeepsExplicitPath(t *testing.T) {
	want := filepath.Join(t.TempDir(), "dsh.cmd")
	if got := DiscoverLauncher(want); got != want {
		t.Fatalf("DiscoverLauncher(%q) = %q, want explicit path", want, got)
	}
}

func TestDiscoverLauncherFindsStandardWindowsInstall(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("Windows installation layout")
	}
	root := t.TempDir()
	launcher := filepath.Join(root, "Programs", "DeepSeek Harness", "resources", "runtime", "cli", "bin", "dsh.cmd")
	if err := os.MkdirAll(filepath.Dir(launcher), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(launcher, []byte("@echo off"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("LOCALAPPDATA", root)
	t.Setenv("PATH", filepath.Join(root, "empty-path"))
	if got := DiscoverLauncher(""); got != launcher {
		t.Fatalf("DiscoverLauncher(\"\") = %q, want %q", got, launcher)
	}
}

// unsetEnv clears variables for one test and restores them afterwards.
func unsetEnv(t *testing.T, names ...string) {
	t.Helper()
	for _, name := range names {
		previous, had := os.LookupEnv(name)
		if err := os.Unsetenv(name); err != nil {
			t.Fatalf("unsetting %s: %v", name, err)
		}
		name := name
		t.Cleanup(func() {
			if had {
				_ = os.Setenv(name, previous)
				return
			}
			_ = os.Unsetenv(name)
		})
	}
}
