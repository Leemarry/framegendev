package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	serviceagent "github.com/mediago-dev/mediago-drama/services/server/internal/service/agent"
)

// Opt-in: exercises the real account and MCP bridge against isolated test data.
func TestNativeLiveProjectMCPAndDurableHistory(t *testing.T) {
	if os.Getenv("MEDIAGO_CODEX_LIVE_TEST") != "1" {
		t.Skip("requires explicit local model usage")
	}
	dir := t.TempDir()
	server := httptest.NewUnstartedServer(nil)
	config := Config{WorkspaceDir: filepath.Join(dir, "workspace"), SettingsDBPath: filepath.Join(dir, "settings.db"), DisableGenerationWorker: true, DisableWorkspaceWatcher: true, AgentID: "codex", AgentBridgeURL: "http://" + server.Listener.Addr().String(), AgentBridgeToken: "native-integration-fixture", AgentRunTimeout: 3 * time.Minute}
	h := newIsolatedHandler(t, nil, config).(*Handler)
	server.Config.Handler = h
	server.Start()
	defer server.Close()
	project, _ := createExternalProjectForTest(t, h, "Native MCP Verification")
	documentJSON, _ := json.Marshal(map[string]string{"title": "Native Verification", "content": "# Verification\n\nNATIVE_PROJECT_DOCUMENT_596", "category": "reference"})
	create := requestJSON(t, h, http.MethodPost, "/api/v1/workspace/documents?projectId="+project.ID, string(documentJSON))
	if create.StatusCode != 200 {
		t.Fatalf("create document: %s", readBody(t, create.Body))
	}
	create.Body.Close()
	sessionID := createAgentSessionForProject(t, h, project.ID)
	send := func(handler *Handler, prompt string) {
		t.Helper()
		raw, _ := json.Marshal(map[string]string{"prompt": prompt})
		response := requestJSON(t, handler, http.MethodPost, "/api/v1/projects/"+project.ID+"/agent/sessions/"+sessionID+"/messages", string(raw))
		body := readBody(t, response.Body)
		response.Body.Close()
		if response.StatusCode != 200 {
			t.Fatalf("submit: %s", body)
		}
		deadline := time.Now().Add(3 * time.Minute)
		for time.Now().Before(deadline) {
			response = requestJSON(t, handler, http.MethodGet, "/api/v1/projects/"+project.ID+"/agent/sessions/"+sessionID+"/status", "")
			var envelope struct {
				Data serviceagent.AgentSessionStatus
			}
			err := json.NewDecoder(response.Body).Decode(&envelope)
			response.Body.Close()
			if err != nil {
				t.Fatal(err)
			}
			if !envelope.Data.Running {
				if envelope.Data.LastStatus != "completed" {
					t.Fatalf("native turn: %s %s", envelope.Data.LastStatus, envelope.Data.LastMessage)
				}
				return
			}
			time.Sleep(200 * time.Millisecond)
		}
		t.Fatal("native turn timed out")
	}
	send(h, "这是只读接入测试：必须调用一次项目 MCP get_project_config；然后读取当前文档目录里的 Native Verification 文档，返回文档中的验证标记。不修改文件，不创建文档，不进行生成。")
	thread, fingerprint := h.api.agentSessions.CodexSessionState(sessionID)
	if thread == "" || fingerprint == "" {
		t.Fatal("native binding not saved")
	}
	chat, err := h.api.workspaceState.LoadAgentChat(project.ID, sessionID)
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(chat)
	calledProjectConfig := false
	for _, message := range chat.Messages {
		if message.Kind == "tool" && strings.Contains(message.Title, "get_project_config") {
			calledProjectConfig = true
		}
	}
	if !strings.Contains(string(raw), "NATIVE_PROJECT_DOCUMENT_596") || !calledProjectConfig {
		t.Fatalf("missing real MCP/document evidence in persisted chat (%d bytes)", len(raw))
	}
	t.Log("real project MCP and document read persisted in application history")
	server.Close()
	if err = h.Close(); err != nil {
		t.Fatal(err)
	}
	restarted := newIsolatedHandler(t, nil, config).(*Handler)
	savedThread, savedFingerprint := restarted.api.agentSessions.CodexSessionState(sessionID)
	if savedThread != thread || savedFingerprint != fingerprint {
		t.Fatal("native binding lost after service restart")
	}
	recovered, err := restarted.api.workspaceState.LoadAgentChat(project.ID, sessionID)
	if err != nil || len(recovered.Messages) != len(chat.Messages) {
		t.Fatal("chat changed after service restart")
	}
	t.Log("service restart restored native binding and complete application history")
}
