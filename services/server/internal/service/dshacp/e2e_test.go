package dshacp_test

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	acp "github.com/coder/acp-go-sdk"
)

// TestEndToEndWithRealDSH speaks ACP to a freshly built dsh-acp binary and lets
// the adapter drive the real DeepSeek Harness CLI. It is skipped unless DSH_CLI
// points at an installed dsh launcher, because it needs credentials and network.
func TestEndToEndWithRealDSH(t *testing.T) {
	dshCLI := strings.TrimSpace(os.Getenv("DSH_CLI"))
	if dshCLI == "" {
		t.Skip("set DSH_CLI to an installed dsh launcher to run the end-to-end check")
	}

	adapter := filepath.Join(t.TempDir(), "dsh-acp"+exeSuffix())
	build := exec.Command("go", "build", "-o", adapter, "./cmd/dsh-acp")
	build.Dir = filepath.Join("..", "..", "..")
	if output, err := build.CombinedOutput(); err != nil {
		t.Fatalf("building dsh-acp: %v\n%s", err, output)
	}

	workspace := t.TempDir()
	child := exec.Command(adapter)
	child.Dir = workspace
	child.Env = append(os.Environ(), "MEDIAGO_DSH_CLI="+dshCLI)
	stdin, err := child.StdinPipe()
	if err != nil {
		t.Fatalf("stdin pipe: %v", err)
	}
	stdout, err := child.StdoutPipe()
	if err != nil {
		t.Fatalf("stdout pipe: %v", err)
	}
	child.Stderr = os.Stderr
	if err := child.Start(); err != nil {
		t.Fatalf("starting dsh-acp: %v", err)
	}
	t.Cleanup(func() {
		_ = child.Process.Kill()
		_, _ = child.Process.Wait()
	})

	client := &recordingClient{}
	conn := acp.NewClientSideConnection(client, stdin, stdout)
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()

	if _, err := conn.Initialize(ctx, acp.InitializeRequest{ProtocolVersion: acp.ProtocolVersionNumber}); err != nil {
		t.Fatalf("initialize: %v", err)
	}
	session, err := conn.NewSession(ctx, acp.NewSessionRequest{
		Cwd:        workspace,
		McpServers: []acp.McpServer{},
	})
	if err != nil {
		t.Fatalf("new session: %v", err)
	}
	response, err := conn.Prompt(ctx, acp.PromptRequest{
		SessionId: session.SessionId,
		Prompt:    []acp.ContentBlock{acp.TextBlock("只回答两个字：收到。不要读取文件，不要执行命令。")},
	})
	if err != nil {
		t.Fatalf("prompt: %v", err)
	}
	if response.StopReason != acp.StopReasonEndTurn {
		t.Fatalf("stop reason = %q, want end_turn", response.StopReason)
	}
	if text := client.message(); !strings.Contains(text, "收到") {
		t.Fatalf("streamed message = %q, want it to contain 收到", text)
	}
}

// recordingClient captures streamed agent messages for assertions.
type recordingClient struct {
	builder strings.Builder
}

func (client *recordingClient) message() string { return client.builder.String() }

func (client *recordingClient) SessionUpdate(_ context.Context, notification acp.SessionNotification) error {
	if chunk := notification.Update.AgentMessageChunk; chunk != nil && chunk.Content.Text != nil {
		client.builder.WriteString(chunk.Content.Text.Text)
	}
	return nil
}

func (client *recordingClient) RequestPermission(context.Context, acp.RequestPermissionRequest) (acp.RequestPermissionResponse, error) {
	return acp.RequestPermissionResponse{
		Outcome: acp.RequestPermissionOutcome{Cancelled: &acp.RequestPermissionOutcomeCancelled{}},
	}, nil
}

func (client *recordingClient) ReadTextFile(context.Context, acp.ReadTextFileRequest) (acp.ReadTextFileResponse, error) {
	return acp.ReadTextFileResponse{}, fmt.Errorf("dsh-acp must not request file reads")
}

func (client *recordingClient) WriteTextFile(context.Context, acp.WriteTextFileRequest) (acp.WriteTextFileResponse, error) {
	return acp.WriteTextFileResponse{}, fmt.Errorf("dsh-acp must not request file writes")
}

func (client *recordingClient) CreateTerminal(context.Context, acp.CreateTerminalRequest) (acp.CreateTerminalResponse, error) {
	return acp.CreateTerminalResponse{}, fmt.Errorf("dsh-acp must not create terminals")
}

func (client *recordingClient) KillTerminal(context.Context, acp.KillTerminalRequest) (acp.KillTerminalResponse, error) {
	return acp.KillTerminalResponse{}, fmt.Errorf("dsh-acp must not kill terminals")
}

func (client *recordingClient) ReleaseTerminal(context.Context, acp.ReleaseTerminalRequest) (acp.ReleaseTerminalResponse, error) {
	return acp.ReleaseTerminalResponse{}, fmt.Errorf("dsh-acp must not release terminals")
}

func (client *recordingClient) TerminalOutput(context.Context, acp.TerminalOutputRequest) (acp.TerminalOutputResponse, error) {
	return acp.TerminalOutputResponse{}, fmt.Errorf("dsh-acp must not read terminals")
}

func (client *recordingClient) WaitForTerminalExit(context.Context, acp.WaitForTerminalExitRequest) (acp.WaitForTerminalExitResponse, error) {
	return acp.WaitForTerminalExitResponse{}, fmt.Errorf("dsh-acp must not wait for terminals")
}

func exeSuffix() string {
	if os.PathSeparator == '\\' {
		return ".exe"
	}
	return ""
}
