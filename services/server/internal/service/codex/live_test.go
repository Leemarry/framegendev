package codex

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/service/agent"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/settings"
)

// This opt-in test uses the current native account/provider and may incur model usage.
func TestNativeLiveLocalConversationAndResume(t *testing.T) {
	if os.Getenv("MEDIAGO_CODEX_LIVE_TEST") != "1" {
		t.Skip("set MEDIAGO_CODEX_LIVE_TEST=1 for a real local Codex turn")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	s := settings.NewSettingsWithStores(nil, nil, nil)
	status := s.InspectCodexRuntime(ctx)
	if status.State != "ok" {
		t.Fatalf("runtime: %s", status.Detail)
	}
	t.Logf("executable=%s version=%s home=%s model=%s", status.Executable, status.Version, status.Home, status.Model)
	workspace := t.TempDir()
	r := NewRunner(s.ResolveCodexRuntime, func(agent.AgentRunRequest) string {
		return "This is a controlled integration test. Follow the user's short verification request. Do not change any files."
	}, nil)
	defer r.Close()
	req := agent.AgentRunRequest{RunID: "live-1", SessionID: "live-session", WorkingDir: workspace, Prompt: "Reply exactly NATIVE_LOCAL_OK_731. Do not use tools."}
	first, err := r.Run(ctx, req, func(agent.AgentEvent) {})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(first.Message, "NATIVE_LOCAL_OK_731") {
		t.Fatalf("unexpected response: %s", first.Message)
	}
	t.Log("first turn returned the expected response")
	if err = os.WriteFile(filepath.Join(workspace, "verification.txt"), []byte("NATIVE_FILE_OK_482"), 0600); err != nil {
		t.Fatal(err)
	}
	req.RunID = "live-2"
	req.CodexThreadID = first.CodexThreadID
	req.CodexFingerprint = first.CodexFingerprint
	req.Prompt = "Read verification.txt from the current working directory using a file-reading tool or command. Reply with its exact content and the verification token you returned in your preceding answer. Do not write files."
	tools := 0
	second, err := r.Run(ctx, req, func(e agent.AgentEvent) {
		if e.ACP != nil && e.ACP.Kind == "toolCall" {
			tools++
		}
		if e.ACP != nil && e.ACP.Kind == "permissionRequest" {
			_ = r.ResolvePermission(req.SessionID, e.ACP.PermissionRequest.RequestID, "decline", false)
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	if second.CodexThreadID != first.CodexThreadID || tools == 0 || !strings.Contains(second.Message, "NATIVE_FILE_OK_482") || !strings.Contains(second.Message, "NATIVE_LOCAL_OK_731") {
		t.Fatalf("resume/file verification failed: sameThread=%v tools=%d response=%s", second.CodexThreadID == first.CodexThreadID, tools, second.Message)
	}
	t.Logf("native resume and real document read passed; tool calls=%d", tools)
}
