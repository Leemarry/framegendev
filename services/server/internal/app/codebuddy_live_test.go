package app

import (
	"context"
	"encoding/json"
	servicegeneration "github.com/mediago-dev/mediago-drama/services/server/internal/service/generation"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	serviceagent "github.com/mediago-dev/mediago-drama/services/server/internal/service/agent"
)

// TestCodeBuddyLiveProjectMCP uses the local CLI account and isolated project data.
func TestCodeBuddyLiveProjectMCP(t *testing.T) {
	binDir := os.Getenv("MEDIAGO_CODEBUDDY_LIVE_BIN_DIR")
	cliPath := os.Getenv("MEDIAGO_CODEBUDDY_LIVE_PATH")
	if binDir == "" && cliPath == "" {
		t.Skip("requires a locally installed and authenticated CodeBuddy CLI")
	}
	dir := t.TempDir()
	server := httptest.NewUnstartedServer(nil)
	config := Config{WorkspaceDir: filepath.Join(dir, "workspace"), SettingsDBPath: filepath.Join(dir, "settings.db"), DisableGenerationWorker: true, DisableWorkspaceWatcher: true, AgentBinDir: binDir, AgentBridgeURL: "http://" + server.Listener.Addr().String(), AgentBridgeToken: "codebuddy-integration-fixture", AgentRunTimeout: 3 * time.Minute}
	config.CodeBuddyPath = cliPath
	h := newIsolatedHandler(t, nil, config).(*Handler)
	server.Config.Handler = h
	server.Start()
	defer server.Close()
	selection := requestJSON(t, h, http.MethodPost, "/api/v1/agent/backends/active", `{"id":"codebuddy"}`)
	selectionBody := readBody(t, selection.Body)
	selection.Body.Close()
	if selection.StatusCode != http.StatusOK || !strings.Contains(selectionBody, `"activeId":"codebuddy"`) {
		t.Fatalf("select CodeBuddy: %s", selectionBody)
	}
	health := requestJSON(t, h, http.MethodGet, "/api/v1/agent/backends/codebuddy/health", "")
	healthBody := readBody(t, health.Body)
	health.Body.Close()
	if health.StatusCode != http.StatusOK || !strings.Contains(healthBody, `"state":"ok"`) {
		t.Fatalf("CodeBuddy health: %s", healthBody)
	}
	project, _ := createExternalProjectForTest(t, h, "CodeBuddy MCP Verification")
	sessionID := createAgentSessionForProject(t, h, project.ID)
	send := func(prompt string) {
		t.Helper()
		raw, _ := json.Marshal(map[string]string{"prompt": prompt})
		response := requestJSON(t, h, http.MethodPost, "/api/v1/projects/"+project.ID+"/agent/sessions/"+sessionID+"/messages", string(raw))
		body := readBody(t, response.Body)
		response.Body.Close()
		if response.StatusCode != http.StatusOK {
			t.Fatalf("submit: %s", body)
		}
	}
	send("这是只读测试：调用项目 MCP 的 get_project_config 工具，然后仅回复 CODEBUDDY_MCP_VERIFIED。不要修改文件。")
	stage := 0
	unrecognized := make(map[string]time.Time)
	deadline := time.Now().Add(3 * time.Minute)
	for time.Now().Before(deadline) {
		response := requestJSON(t, h, http.MethodGet, "/api/v1/projects/"+project.ID+"/agent/sessions/"+sessionID+"/status", "")
		var envelope struct {
			Data serviceagent.AgentSessionStatus
		}
		err := json.NewDecoder(response.Body).Decode(&envelope)
		response.Body.Close()
		if err != nil {
			t.Fatal(err)
		}
		for _, permission := range envelope.Data.PendingPermissions {
			chat, err := h.api.workspaceState.LoadAgentChat(project.ID, sessionID)
			if err != nil {
				t.Fatal(err)
			}
			allowed := false
			allowedTool := "mcp__mediago_drama__get_project_config"
			if stage == 1 {
				allowedTool = "mcp__mediago_drama__load_skill"
			}
			for _, message := range chat.Messages {
				toolCallID, _ := message.Metadata["toolCallId"].(string)
				if message.Kind == "tool" && message.Title == allowedTool && toolCallID == permission.ToolCall.ID {
					allowed = true
				}
			}
			if !allowed {
				if first, ok := unrecognized[permission.RequestID]; !ok {
					unrecognized[permission.RequestID] = time.Now()
				} else if time.Since(first) > 5*time.Second {
					t.Fatalf("refusing unrecognized permission request %s", permission.RequestID)
				}
				continue
			}
			for _, option := range permission.Options {
				if option.Kind != "allow_once" {
					continue
				}
				decision, _ := json.Marshal(map[string]string{"optionId": option.OptionID})
				result := requestJSON(t, h, http.MethodPost, "/api/v1/projects/"+project.ID+"/agent/sessions/"+sessionID+"/permission-requests/"+permission.RequestID+"/decision", string(decision))
				result.Body.Close()
				if result.StatusCode != http.StatusOK {
					t.Fatalf("permission decision returned %d", result.StatusCode)
				}
				break
			}
		}
		if !envelope.Data.Running {
			if envelope.Data.LastStatus != "completed" {
				t.Fatalf("turn: %s %s", envelope.Data.LastStatus, envelope.Data.LastMessage)
			}
			chat, err := h.api.workspaceState.LoadAgentChat(project.ID, sessionID)
			if err != nil {
				t.Fatal(err)
			}
			called, skillLoaded, replies := false, false, 0
			for _, message := range chat.Messages {
				if message.Kind == "tool" && message.Status == "complete" && strings.Contains(message.Title, "get_project_config") {
					called = true
				}
				if message.Kind == "tool" && message.Status == "complete" && message.Title == "mcp__mediago_drama__load_skill" {
					skillLoaded = true
				}
				if message.Role == "assistant" && message.Kind == "message" && strings.Contains(message.Content, "CODEBUDDY_MCP_VERIFIED") {
					replies++
				}
			}
			if !called || replies <= stage || (stage == 1 && !skillLoaded) {
				t.Fatalf("missing MCP call, skill or assistant reply: called=%t skill=%t replies=%d stage=%d", called, skillLoaded, replies, stage)
			}
			if stage == 1 {
				return
			}
			stage = 1
			send("先用项目 MCP 的 load_skill 工具装载 screenplay-writer，然后只回复你上一条消息中的验证标记。不要修改文件或使用其他工具。")
		}
		time.Sleep(200 * time.Millisecond)
	}
	t.Fatal("CodeBuddy turn timed out")
}

// TestLocalAgentTextLive verifies the actual catalog-to-execution path in isolated app storage.
func TestLocalAgentTextLive(t *testing.T) {
	cliPath := os.Getenv("MEDIAGO_CODEBUDDY_LIVE_PATH")
	if cliPath == "" {
		t.Skip("requires a locally installed and authenticated CodeBuddy CLI")
	}
	dir := t.TempDir()
	h := newIsolatedHandler(t, nil, Config{WorkspaceDir: filepath.Join(dir, "workspace"), SettingsDBPath: filepath.Join(dir, "settings.db"), DisableGenerationWorker: true, DisableWorkspaceWatcher: true, CodeBuddyPath: cliPath}).(*Handler)
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	response := requestJSON(t, h, http.MethodGet, "/api/v1/generation/text-agents", "")
	body := readBody(t, response.Body)
	response.Body.Close()
	if response.StatusCode != 200 || !strings.Contains(body, `"id":"codebuddy"`) {
		t.Fatalf("local catalog: %s", body)
	}
	text, err := h.api.generation.CompleteText(ctx, servicegeneration.TextCompletionRequest{RouteID: "local-agent/codebuddy/hy4-preview", Prompt: "这是文本通路验证，请只回复 LOCAL_AGENT_TEXT_OK，不要使用工具。"})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(text, "LOCAL_AGENT_TEXT_OK") {
		t.Fatalf("unexpected reply: %q", text)
	}
	t.Log("CodeBuddy selected model completed real text utility turn")
}
