package app

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"
)

func TestBackendPathAPIPersistsAcrossRestart(t *testing.T) {
	dir := t.TempDir()
	config := Config{WorkspaceDir: filepath.Join(dir, "workspace"), SettingsDBPath: filepath.Join(dir, "settings.db"), DisableGenerationWorker: true, DisableWorkspaceWatcher: true, agentRunner: fakeAgentRunner{}, documentOperationRunner: fakeDocumentOperationRunner{}}
	h := newIsolatedHandler(t, nil, config)
	path := filepath.Join(dir, "custom install", "dsh.cmd")
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("fixture"), 0700); err != nil {
		t.Fatal(err)
	}
	body, _ := json.Marshal(map[string]string{"path": path})
	response := requestJSON(t, h, http.MethodPut, "/api/v1/agent/backends/dsh/path", string(body))
	if response.StatusCode != http.StatusOK {
		t.Fatalf("save: %s", readBody(t, response.Body))
	}
	response.Body.Close()
	if err := h.(*Handler).Close(); err != nil {
		t.Fatal(err)
	}
	h = newIsolatedHandler(t, nil, config)
	assertPath := func(want string) {
		t.Helper()
		response := requestJSON(t, h, http.MethodGet, "/api/v1/agent/backends/dsh/path", "")
		defer response.Body.Close()
		var result struct{ Data struct{ Path string } }
		if err := json.NewDecoder(response.Body).Decode(&result); err != nil {
			t.Fatal(err)
		}
		if response.StatusCode != http.StatusOK || result.Data.Path != want {
			t.Fatalf("path = %q, want %q", result.Data.Path, want)
		}
	}
	assertPath(path)
	response = requestJSON(t, h, http.MethodPut, "/api/v1/agent/backends/dsh/path", `{"path":"relative/missing"}`)
	if response.StatusCode != http.StatusBadRequest {
		t.Fatal("invalid path accepted")
	}
	response.Body.Close()
	assertPath(path)
	t.Setenv("PATH", filepath.Dir(path)+string(os.PathListSeparator)+os.Getenv("PATH"))
	response = requestJSON(t, h, http.MethodPut, "/api/v1/agent/backends/dsh/path", `{"path":""}`)
	if response.StatusCode != http.StatusOK {
		t.Fatal("reset failed")
	}
	response.Body.Close()
	assertPath("")
}

func TestResetDiscoveryPreservesManualPathWhenNoStandardInstallExists(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("PATH", dir)
	t.Setenv("APPDATA", dir)
	t.Setenv("LOCALAPPDATA", dir)
	t.Setenv("USERPROFILE", dir)
	t.Setenv("HOME", dir)
	config := Config{WorkspaceDir: filepath.Join(dir, "workspace"), SettingsDBPath: filepath.Join(dir, "settings.db"), DisableGenerationWorker: true, DisableWorkspaceWatcher: true, agentRunner: fakeAgentRunner{}, documentOperationRunner: fakeDocumentOperationRunner{}}
	h := newIsolatedHandler(t, nil, config)
	entry := filepath.Join(dir, "custom", "codebuddy.exe")
	if err := os.MkdirAll(filepath.Dir(entry), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(entry, []byte("fixture"), 0700); err != nil {
		t.Fatal(err)
	}
	body, _ := json.Marshal(map[string]string{"path": entry})
	response := requestJSON(t, h, http.MethodPut, "/api/v1/agent/backends/codebuddy/path", string(body))
	response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatal("manual path failed")
	}
	response = requestJSON(t, h, http.MethodPut, "/api/v1/agent/backends/codebuddy/path", `{"path":""}`)
	response.Body.Close()
	if response.StatusCode != http.StatusBadRequest {
		t.Fatalf("unavailable automatic discovery replaced valid override: %d", response.StatusCode)
	}
	response = requestJSON(t, h, http.MethodGet, "/api/v1/agent/backends/codebuddy/path", "")
	defer response.Body.Close()
	var result struct{ Data struct{ Path string } }
	if err := json.NewDecoder(response.Body).Decode(&result); err != nil {
		t.Fatal(err)
	}
	if result.Data.Path != entry {
		t.Fatalf("manual path lost: %q", result.Data.Path)
	}
}
