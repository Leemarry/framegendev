package acp

import (
	"context"
	"encoding/base64"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"time"

	sdk "github.com/coder/acp-go-sdk"
)

// TextRuntime runs isolated ACP utility turns without project tools or filesystem access.
// Command and Env are resolved on each call so installation and path changes take effect.
type TextRuntime struct {
	Command func() (string, []string, error)
	Env     func() map[string]string
}

type textClient struct {
	acpClient
}

func (c *textClient) ReadTextFile(context.Context, sdk.ReadTextFileRequest) (sdk.ReadTextFileResponse, error) {
	return sdk.ReadTextFileResponse{}, fmt.Errorf("file access is disabled for text utilities")
}
func (c *textClient) WriteTextFile(context.Context, sdk.WriteTextFileRequest) (sdk.WriteTextFileResponse, error) {
	return sdk.WriteTextFileResponse{}, fmt.Errorf("file access is disabled for text utilities")
}
func (c *textClient) RequestPermission(context.Context, sdk.RequestPermissionRequest) (sdk.RequestPermissionResponse, error) {
	return sdk.RequestPermissionResponse{Outcome: sdk.RequestPermissionOutcome{Cancelled: &sdk.RequestPermissionOutcomeCancelled{}}}, nil
}
func (c *textClient) SessionUpdate(_ context.Context, notification sdk.SessionNotification) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if chunk := notification.Update.AgentMessageChunk; chunk != nil && chunk.Content.Text != nil {
		c.message.WriteString(chunk.Content.Text.Text)
	}
	return nil
}

func (r *TextRuntime) session(ctx context.Context, run func(*sdk.ClientSideConnection, sdk.NewSessionResponse, *textClient) error) error {
	_, argv, err := r.Command()
	if err != nil {
		return err
	}
	if len(argv) == 0 {
		return fmt.Errorf("ACP executable is missing")
	}
	dir, err := os.MkdirTemp("", "mediago-text-agent-")
	if err != nil {
		return fmt.Errorf("creating text workspace: %w", err)
	}
	defer os.RemoveAll(dir)
	cmd := exec.CommandContext(ctx, argv[0], argv[1:]...)
	cmd.Dir = dir
	config := ProcessConfig{}
	if r.Env != nil {
		config.Env = r.Env()
	}
	cmd.Env = mergedProcessEnv(config)
	cmd.Stderr = io.Discard
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	defer stdin.Close()
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	defer stdout.Close()
	closeTree, err := startACPProcess(cmd)
	if err != nil {
		return err
	}
	defer cleanupACPProcess(cmd, stdin, stdout, []any{"purpose", "text_utility"}, cmd.Process.Pid, time.Now(), closeTree)
	client := &textClient{}
	conn := sdk.NewClientSideConnection(client, stdin, stdout)
	conn.SetLogger(acpLog())
	if _, err := conn.Initialize(ctx, sdk.InitializeRequest{ProtocolVersion: sdk.ProtocolVersionNumber, ClientInfo: &sdk.Implementation{Name: "MediaGo Drama text utility", Version: "1"}}); err != nil {
		return fmt.Errorf("initializing text Agent: %w", err)
	}
	session, err := conn.NewSession(ctx, sdk.NewSessionRequest{Cwd: dir, McpServers: []sdk.McpServer{}})
	if err != nil {
		return fmt.Errorf("creating text Agent session: %w", err)
	}
	return run(conn, session, client)
}

// Inspect reads advertised models and verifies session creation without spending tokens.
func (r *TextRuntime) Inspect(ctx context.Context) (AgentRuntimeConfigResponse, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	var config AgentRuntimeConfigResponse
	err := r.session(ctx, func(_ *sdk.ClientSideConnection, session sdk.NewSessionResponse, _ *textClient) error {
		config = agentRuntimeConfigFromACPSession(session, agentRuntimeModelFilter{})
		return nil
	})
	return config, err
}

// Complete returns only assistant text from one ACP prompt, denying tool permission requests.
func (r *TextRuntime) Complete(ctx context.Context, prompt, model string) (string, error) {
	return r.CompleteWithImages(ctx, prompt, model, nil)
}

// CompleteWithImages sends inline image blocks with the utility prompt.
func (r *TextRuntime) CompleteWithImages(ctx context.Context, prompt, model string, references []string) (string, error) {
	blocks, err := utilityPromptBlocks(prompt, references)
	if err != nil {
		return "", err
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Minute)
	defer cancel()
	var result string
	err = r.session(ctx, func(conn *sdk.ClientSideConnection, session sdk.NewSessionResponse, client *textClient) error {
		config := agentRuntimeConfigFromACPSession(session, agentRuntimeModelFilter{})
		if model = strings.TrimSpace(model); model != "" {
			if config.Model == nil {
				return fmt.Errorf("Agent does not advertise model selection")
			}
			found := false
			for _, choice := range config.Model.Options {
				if choice.Value == model {
					found = true
					break
				}
			}
			if !found {
				return fmt.Errorf("Agent no longer offers model %q; refresh the model menu", model)
			}
			_, err := conn.SetSessionConfigOption(ctx, sdk.SetSessionConfigOptionRequest{ValueId: &sdk.SetSessionConfigOptionValueId{SessionId: session.SessionId, ConfigId: sdk.SessionConfigId(config.Model.ConfigID), Value: sdk.SessionConfigValueId(model)}})
			if err != nil {
				return fmt.Errorf("selecting text model: %w", err)
			}
		}
		response, err := conn.Prompt(ctx, sdk.PromptRequest{SessionId: session.SessionId, Prompt: blocks})
		if err != nil {
			return err
		}
		if response.StopReason != sdk.StopReasonEndTurn {
			return fmt.Errorf("text Agent stopped: %s", response.StopReason)
		}
		client.mu.Lock()
		result = strings.TrimSpace(client.message.String())
		client.mu.Unlock()
		if result == "" {
			return fmt.Errorf("text Agent returned no text")
		}
		return nil
	})
	return result, err
}

func utilityPromptBlocks(prompt string, references []string) ([]sdk.ContentBlock, error) {
	blocks := []sdk.ContentBlock{sdk.TextBlock(prompt)}
	for _, reference := range references {
		metadata, data, ok := strings.Cut(strings.TrimPrefix(reference, "data:"), ",")
		if !ok || !strings.HasPrefix(reference, "data:image/") || !strings.HasSuffix(metadata, ";base64") {
			return nil, fmt.Errorf("本地 Agent 需要项目素材中的图片")
		}
		if _, err := base64.StdEncoding.DecodeString(data); err != nil {
			return nil, fmt.Errorf("图片附件编码无效: %w", err)
		}
		blocks = append(blocks, sdk.ImageBlock(data, strings.TrimSuffix(metadata, ";base64")))
	}
	return blocks, nil
}
