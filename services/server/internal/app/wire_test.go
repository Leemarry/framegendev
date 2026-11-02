package app

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/mediago-dev/mediago-drama/services/server/internal/http/middleware"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
	serviceacp "github.com/mediago-dev/mediago-drama/services/server/internal/service/acp"
	serviceshared "github.com/mediago-dev/mediago-drama/services/server/internal/service/shared"
	"github.com/mediago-dev/mediago-drama/services/server/internal/testutil"
)

func TestNewHandlerRequiresSidecarToken(t *testing.T) {
	const token = "sidecar-token-with-at-least-thirty-two-bytes"
	workspaceDir := filepath.Join(t.TempDir(), "workspace")
	handler := newIsolatedHandler(t,
		fstest.MapFS{"index.html": {Data: []byte("<html>workspace</html>")}},
		Config{
			WorkspaceDir:            workspaceDir,
			SidecarToken:            token,
			AgentBridgeToken:        "agent-bridge-token",
			DisableGenerationWorker: true,
			DisableWorkspaceWatcher: true,
			agentRunner:             fakeAgentRunner{},
			documentOperationRunner: fakeDocumentOperationRunner{},
		},
	)
	if closer, ok := handler.(interface{ Close() error }); ok {
		t.Cleanup(func() { _ = closer.Close() })
	}

	missing := httptest.NewRequest(http.MethodGet, "/api/v1/health", nil)
	missingResponse := httptest.NewRecorder()
	handler.ServeHTTP(missingResponse, missing)
	if missingResponse.Code != http.StatusUnauthorized {
		t.Fatalf("missing token status = %d, want %d", missingResponse.Code, http.StatusUnauthorized)
	}

	authorized := httptest.NewRequest(http.MethodGet, "/api/v1/health", nil)
	authorized.Header.Set(middleware.SidecarTokenHeader, token)
	authorizedResponse := httptest.NewRecorder()
	handler.ServeHTTP(authorizedResponse, authorized)
	if authorizedResponse.Code != http.StatusOK {
		t.Fatalf("authorized status = %d, want %d", authorizedResponse.Code, http.StatusOK)
	}
}

func TestNewHandlerDefaultsSettingsDBToWorkspaceDatabaseDir(t *testing.T) {
	workspaceDir := filepath.Join(t.TempDir(), "workspace")
	paths := serviceshared.WorkspacePathsFor(workspaceDir)
	legacyRepos, err := repository.OpenSettingsRepositories(paths.DatabasePath())
	testutil.CloseDB(t, legacyRepos.DB)
	if err != nil {
		t.Fatalf("opening legacy settings database: %v", err)
	}
	if err := legacyRepos.APIKeys.Set("openrouter", "sk-legacy-settings"); err != nil {
		t.Fatalf("writing legacy API key: %v", err)
	}

	handler := newIsolatedHandler(t,
		fstest.MapFS{
			"index.html": {
				Data: []byte("<html>workspace</html>"),
			},
		},
		Config{
			WorkspaceDir:            workspaceDir,
			ModelPlatforms:          []string{"openrouter"},
			DisableGenerationWorker: true,
			DisableWorkspaceWatcher: true,
			agentRunner:             fakeAgentRunner{},
			documentOperationRunner: fakeDocumentOperationRunner{},
		},
	)
	if closer, ok := handler.(interface{ Close() error }); ok {
		t.Cleanup(func() {
			if err := closer.Close(); err != nil {
				t.Fatalf("closing handler: %v", err)
			}
		})
	}

	if paths.SettingsDatabasePath() == paths.DatabasePath() {
		t.Fatalf("settings database path should be separate from workspace database path")
	}
	assertPathExists(t, paths.DatabasePath())
	assertPathExists(t, paths.SettingsDatabasePath())

	response := requestJSON(t, handler, http.MethodGet, "/api/v1/prompt-categories", "")
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatalf("status code = %d, want %d: %s", response.StatusCode, http.StatusOK, readBody(t, response.Body))
	}

	keys := requestJSON(t, handler, http.MethodGet, "/api/v1/settings/api-keys", "")
	defer keys.Body.Close()
	if keys.StatusCode != http.StatusOK {
		t.Fatalf("keys status code = %d, want %d: %s", keys.StatusCode, http.StatusOK, readBody(t, keys.Body))
	}
	body := readBody(t, keys.Body)
	if !strings.Contains(body, `"id":"openrouter"`) ||
		!strings.Contains(body, `"source":"settings"`) ||
		!strings.Contains(body, `"sk-l••••••••ings"`) {
		t.Fatalf("body = %s, want migrated masked openrouter key", body)
	}
}

func TestHealthIsNotReadyWhenRepositoryInitializationFails(t *testing.T) {
	root := t.TempDir()
	blockedParent := filepath.Join(root, "blocked")
	if err := os.WriteFile(blockedParent, []byte("not a directory"), 0o600); err != nil {
		t.Fatalf("creating blocked settings parent: %v", err)
	}
	handler := newIsolatedHandler(t,
		fstest.MapFS{"index.html": {Data: []byte("<html>workspace</html>")}},
		Config{
			WorkspaceDir:            filepath.Join(root, "workspace"),
			SettingsDBPath:          filepath.Join(blockedParent, "settings.sqlite"),
			DisableGenerationWorker: true,
			DisableWorkspaceWatcher: true,
			agentRunner:             fakeAgentRunner{},
			documentOperationRunner: fakeDocumentOperationRunner{},
		},
	)
	if closer, ok := handler.(interface{ Close() error }); ok {
		t.Cleanup(func() { _ = closer.Close() })
	}

	response := requestJSON(t, handler, http.MethodGet, "/api/v1/health", "")
	defer response.Body.Close()
	if response.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("status code = %d, want %d: %s", response.StatusCode, http.StatusServiceUnavailable, readBody(t, response.Body))
	}
	body := readBody(t, response.Body)
	if !strings.Contains(body, `"ready":false`) || !strings.Contains(body, `"status":"not_ready"`) {
		t.Fatalf("body = %s, want non-ready status", body)
	}
}

func TestUseNativeACPInstructionsSupportsInlineRollback(t *testing.T) {
	if !useNativeACPInstructions("") || !useNativeACPInstructions("native") {
		t.Fatal("empty and native delivery should use native instructions")
	}
	if useNativeACPInstructions(" INLINE ") {
		t.Fatal("inline delivery should keep the compatibility prompt path")
	}
}

func TestNewHandlerDoesNotPrepareLegacyCodexACPEnvironment(t *testing.T) {
	runner := &processConfigCapturingRunner{}
	handler := newIsolatedHandler(t, fstest.MapFS{"index.html": {Data: []byte("workspace")}}, Config{WorkspaceDir: t.TempDir(), DisableGenerationWorker: true, DisableWorkspaceWatcher: true, agentRunner: runner, documentOperationRunner: fakeDocumentOperationRunner{}})
	closeTestHandler(t, handler)
	cfg, err := runner.processConfigProvider.PrepareACPProcessConfig(context.Background(), serviceacp.ProcessConfigRequest{AgentID: "codex", FixedInstructions: "native instructions"})
	if err != nil {
		t.Fatal(err)
	}
	if len(cfg.Env) != 0 || cfg.NativeInstructionsInjected {
		t.Fatal("native Codex still depends on ACP environment injection")
	}
}

func TestNewHandlerWiresCodeBuddyProcessConfig(t *testing.T) {
	cli := filepath.Join(t.TempDir(), "codebuddy.js")
	if err := os.WriteFile(cli, []byte("test"), 0600); err != nil {
		t.Fatal(err)
	}
	runner := &processConfigCapturingRunner{}
	handler := newIsolatedHandler(t, fstest.MapFS{"index.html": {Data: []byte("workspace")}}, Config{WorkspaceDir: t.TempDir(), AgentID: "codebuddy", CodeBuddyPath: cli, AgentBinDir: t.TempDir(), DisableGenerationWorker: true, DisableWorkspaceWatcher: true, agentRunner: runner, documentOperationRunner: fakeDocumentOperationRunner{}})
	closeTestHandler(t, handler)
	if runner.backendSelectionFn == nil {
		t.Fatal("agent runner did not receive the backend selection provider")
	}
	if id, argv, err := runner.backendSelectionFn(); err != nil || id != "codebuddy" || len(argv) != 3 {
		t.Fatalf("backend selection = %q %#v", id, argv)
	}
	config, err := runner.processConfigProvider.PrepareACPProcessConfig(context.Background(), serviceacp.ProcessConfigRequest{AgentID: "codebuddy"})
	if err != nil {
		t.Fatal(err)
	}
	if config.Env["CODEBUDDY_DEFER_TOOL_LOADING"] != "0" || config.Env["CODEBUDDY_FORCE_LITE_WB_BUNDLE"] != "0" || config.NativeInstructionsInjected {
		t.Fatalf("unexpected CodeBuddy process configuration: %#v", config)
	}
}

func TestNewHandlerWiresDSHProcessConfig(t *testing.T) {
	workspaceDir := filepath.Join(t.TempDir(), "workspace")
	runner := &processConfigCapturingRunner{}
	handler := newIsolatedHandler(t,
		fstest.MapFS{"index.html": {Data: []byte("<html>workspace</html>")}},
		Config{
			WorkspaceDir:            workspaceDir,
			AgentID:                 "dsh",
			DSHCommand:              `C:\tools\dsh.cmd`,
			DSHProfile:              "headless",
			DSHHome:                 `D:\dsh-home`,
			PromptDelivery:          "native",
			DisableGenerationWorker: true,
			DisableWorkspaceWatcher: true,
			agentRunner:             runner,
			documentOperationRunner: fakeDocumentOperationRunner{},
		},
	)
	closeTestHandler(t, handler)
	if runner.processConfigProvider == nil {
		t.Fatal("agent runner did not receive the ACP process config provider")
	}

	processConfig, err := runner.processConfigProvider.PrepareACPProcessConfig(context.Background(), serviceacp.ProcessConfigRequest{
		AgentID:           "dsh",
		WorkspaceDir:      workspaceDir,
		FixedInstructions: "MediaGo fixed instructions",
	})
	if err != nil {
		t.Fatalf("preparing dsh process config: %v", err)
	}
	// The adapter has no native instruction channel, so instructions must be inlined.
	if processConfig.NativeInstructionsInjected {
		t.Fatal("dsh process config must not claim native instruction injection")
	}
	if got := processConfig.Env["MEDIAGO_DSH_CLI"]; got != `C:\tools\dsh.cmd` {
		t.Fatalf("MEDIAGO_DSH_CLI = %q, want the configured dsh path", got)
	}
	if got := processConfig.Env["MEDIAGO_DSH_PROFILE"]; got != "headless" {
		t.Fatalf("MEDIAGO_DSH_PROFILE = %q, want headless", got)
	}
	if got := processConfig.Env["MEDIAGO_DSH_HOME"]; got != `D:\dsh-home` {
		t.Fatalf("MEDIAGO_DSH_HOME = %q, want the configured home", got)
	}
}

func TestDSHProcessEnvOmitsUnsetValues(t *testing.T) {
	if env := dshProcessEnv(Config{}); len(env) != 0 {
		t.Fatalf("env = %#v, want empty when nothing is configured", env)
	}
}

type processConfigCapturingRunner struct {
	fakeAgentRunner
	processConfigProvider serviceacp.ProcessConfigProvider
	backendSelectionFn    func() (string, []string, error)
}

func (runner *processConfigCapturingRunner) SetProcessConfigProvider(provider serviceacp.ProcessConfigProvider) {
	runner.processConfigProvider = provider
}

func (runner *processConfigCapturingRunner) SetBackendSelectionProvider(provider func() (string, []string, error)) {
	runner.backendSelectionFn = provider
}
