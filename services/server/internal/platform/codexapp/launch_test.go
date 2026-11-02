package codexapp

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestNativeEnvironmentKeepsCredentialsAndIsolatesConversation(t *testing.T) {
	t.Setenv("CUSTOM_PROVIDER_KEY", "fixture-key")
	t.Setenv("CODEX_THREAD_ID", "parent-thread")
	t.Setenv("CODEX_APP_TOOLS_PIPE_PATH", "parent-pipe")
	t.Setenv("CODEX_CONFIG", "parent-overrides")
	env := strings.Join(launchEnv(Launch{Home: t.TempDir()}), "\n")
	if !strings.Contains(env, "CUSTOM_PROVIDER_KEY=fixture-key") {
		t.Fatal("native credentials lost")
	}
	for _, value := range []string{"parent-thread", "parent-pipe", "parent-overrides"} {
		if strings.Contains(env, value) {
			t.Fatal("inherited hosting conversation")
		}
	}
}

func TestNativeEnvironmentPreservesProxyExclusionsAndAddsLoopback(t *testing.T) {
	t.Setenv("NO_PROXY", "internal.example")
	env := strings.Join(launchEnv(Launch{}), "\n")
	for _, value := range []string{"internal.example", "localhost", "127.0.0.1", "::1"} {
		if !strings.Contains(env, value) {
			t.Fatalf("missing proxy exclusion %q", value)
		}
	}
}

func TestNativeInvalidDesktopPathDoesNotFallBack(t *testing.T) {
	t.Setenv("CODEX_APP_RUNTIME_CLI_PATH", filepath.Join(t.TempDir(), "missing.exe"))
	if _, _, err := ResolveExecutable(""); err == nil {
		t.Fatal("stale desktop path fell back")
	}
	path := writeFakeAppServer(t)
	got, source, err := ResolveExecutable(path)
	if err != nil || got != path || source != "explicit" {
		t.Fatalf("explicit source: %s %s %v", got, source, err)
	}
}

func TestNativeWindowsLauncherWithSpaces(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("Windows launcher")
	}
	binary := writeFakeAppServer(t)
	dir := filepath.Join(t.TempDir(), "folder with spaces")
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	script := filepath.Join(dir, "codex launcher.cmd")
	if err := os.WriteFile(script, []byte("@echo off\r\n\""+binary+"\" %*\r\n"), 0600); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	s, err := Start(ctx, script)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if err = s.Call(ctx, "test/call", nil, nil); err != nil {
		t.Fatal(err)
	}
}

func TestNativeConcurrentCallsSurviveTimeout(t *testing.T) {
	s, err := Start(context.Background(), writeFakeAppServer(t))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		if err := s.Call(ctx, "test/no-response", nil, nil); !errors.Is(err, context.DeadlineExceeded) {
			t.Errorf("timeout: %v", err)
		}
	}()
	for range 5 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := s.Call(context.Background(), "test/call", nil, nil); err != nil {
				t.Errorf("call: %v", err)
			}
		}()
	}
	wg.Wait()
	for range 5 {
		if m, err := s.Next(context.Background()); err != nil || m.Method != "test/notification" {
			t.Fatalf("notification: %v %v", m, err)
		}
	}
	cancelled, stop := context.WithCancel(context.Background())
	stop()
	if err = s.Call(cancelled, "test/call", nil, nil); !errors.Is(err, context.Canceled) {
		t.Fatal("cancelled call submitted")
	}
}

func TestNativeErrorsClassifyAndRedact(t *testing.T) {
	for _, tc := range []struct{ message, stage string }{{"401 Unauthorized bearer fixture-token", "authentication"}, {"invalid config.toml api_key=fixture-token", "configuration"}, {"model not found", "model"}} {
		err := Failure("model", errors.New(tc.message))
		var native *RuntimeError
		if !errors.As(err, &native) || native.Stage != tc.stage || strings.Contains(err.Error(), "fixture-token") {
			t.Fatalf("classification/redaction: %v", err)
		}
	}
}

func TestNativeDiagnosticKeepsHTTPStatusWithoutLeakingHeaders(t *testing.T) {
	input := "HTTP 401 Unauthorized Authorization: Bearer fixture-token api key=another-secret https://example.invalid/private?token=hidden"
	result := SafeMessage(input)
	if !strings.Contains(result, "HTTP 401") {
		t.Fatal("HTTP failure reason removed")
	}
	for _, secret := range []string{"fixture-token", "another-secret", "example.invalid", "hidden"} {
		if strings.Contains(result, secret) {
			t.Fatalf("diagnostic exposed %s", secret)
		}
	}
}
