// Package codexapp provides the shared native Codex app-server transport.
package codexapp

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/childprocess"
	"io"
	"os/exec"
	"strings"
	"sync"
	"time"
)

// Message is a response, server request, or notification from app-server.
type Message struct {
	ID     json.RawMessage "json:\"id,omitempty\""
	Method string          "json:\"method,omitempty\""
	Params json.RawMessage "json:\"params,omitempty\""
	Result json.RawMessage "json:\"result,omitempty\""
	Error  *RPCError       "json:\"error,omitempty\""
}

// RPCError is a structured app-server failure.
type RPCError struct {
	Code    int    "json:\"code\""
	Message string "json:\"message\""
}

func (e *RPCError) Error() string {
	return fmt.Sprintf("app-server request failed (%d): %s", e.Code, SafeMessage(e.Message))
}

// Client is the app-server surface used by account and text services.
type Client interface {
	Call(context.Context, string, any, any) error
	Next(context.Context) (Message, error)
	Close()
}

// Session multiplexes calls and server events on one owned stdio process.
type Session struct {
	stderr    *diagnosticBuffer
	closeTree func() error
	cancel    context.CancelFunc
	cmd       *exec.Cmd
	stdin     io.WriteCloser
	writeMu   sync.Mutex
	mu        sync.Mutex
	nextID    int
	calls     map[string]chan Message
	queue     []Message
	wake      chan struct{}
	done      chan struct{}
	readErr   error
	closeOnce sync.Once
}

// Start initializes app-server using native configuration.
func Start(ctx context.Context, bin string) (*Session, error) {
	return StartWithOptions(ctx, Launch{Executable: bin})
}

// StartWithHome initializes app-server with an explicit configuration directory.
func StartWithHome(ctx context.Context, bin, home string) (*Session, error) {
	return StartWithOptions(ctx, Launch{Executable: bin, Home: home})
}

// StartWithOptions starts one private native process. It never edits configuration.
func StartWithOptions(parent context.Context, options Launch) (*Session, error) {
	if strings.TrimSpace(options.Executable) == "" {
		return nil, fmt.Errorf("Codex executable is required")
	}
	ctx, cancel := context.WithCancel(parent)
	cmd := Command(ctx, options.Executable, "app-server")
	cmd.Env = launchEnv(options)
	cmd.WaitDelay = time.Second
	stdin, err := cmd.StdinPipe()
	if err != nil {
		cancel()
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		cancel()
		_ = stdin.Close()
		return nil, err
	}
	diagnostics := &diagnosticBuffer{}
	cmd.Stderr = diagnostics
	closeTree, err := childprocess.Start(cmd)
	if err != nil {
		cancel()
		_ = stdin.Close()
		return nil, Failure("start", err)
	}
	s := &Session{stderr: diagnostics, closeTree: closeTree, cancel: cancel, cmd: cmd, stdin: stdin, calls: map[string]chan Message{}, wake: make(chan struct{}, 1), done: make(chan struct{})}
	go s.readLoop(stdout)
	initCtx, initCancel := context.WithTimeout(ctx, 20*time.Second)
	defer initCancel()
	if err = s.Call(initCtx, "initialize", map[string]any{"clientInfo": map[string]string{"name": "mediago-drama", "title": "MediaGo Drama", "version": "1"}, "capabilities": map[string]bool{"experimentalApi": true}}, nil); err == nil {
		err = s.write(map[string]any{"method": "initialized"})
	}
	if err != nil {
		s.Close()
		return nil, Failure("initialize", err)
	}
	return s, nil
}

func (s *Session) readLoop(stdout io.Reader) {
	scan := bufio.NewScanner(stdout)
	scan.Buffer(make([]byte, 64*1024), 16*1024*1024)
	var failure error
	for scan.Scan() {
		var m Message
		if err := json.Unmarshal(scan.Bytes(), &m); err != nil {
			failure = fmt.Errorf("decoding app-server message: %w", err)
			break
		}
		s.mu.Lock()
		receiver, ok := s.calls[string(m.ID)]
		if m.Method == "" && ok {
			delete(s.calls, string(m.ID))
			receiver <- m
		} else {
			s.queue = append(s.queue, m)
			select {
			case s.wake <- struct{}{}:
			default:
			}
		}
		s.mu.Unlock()
	}
	if failure == nil {
		failure = scan.Err()
	}
	if failure == nil {
		failure = io.EOF
		if detail := s.stderr.message(); detail != "" && detail != "request failed" {
			failure = fmt.Errorf("Codex 进程退出: %s", detail)
		}
	}
	s.mu.Lock()
	s.readErr = failure
	s.mu.Unlock()
	close(s.done)
}

// Call waits for its response while the independent reader continues receiving events.
func (s *Session) Call(ctx context.Context, method string, params, output any) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	s.mu.Lock()
	s.nextID++
	id := s.nextID
	key := fmt.Sprint(id)
	ch := make(chan Message, 1)
	s.calls[key] = ch
	s.mu.Unlock()
	defer func() { s.mu.Lock(); delete(s.calls, key); s.mu.Unlock() }()
	if err := s.write(map[string]any{"id": id, "method": method, "params": params}); err != nil {
		return err
	}
	var message Message
	select {
	case message = <-ch:
	case <-ctx.Done():
		return ctx.Err()
	case <-s.done:
		select {
		case message = <-ch:
		default:
			return s.failure()
		}
	}
	if message.Error != nil {
		return message.Error
	}
	if output != nil && len(message.Result) > 0 {
		if err := json.Unmarshal(message.Result, output); err != nil {
			return fmt.Errorf("decoding app-server response: %w", err)
		}
	}
	return nil
}

// Next returns a queued server request or notification, respecting cancellation.
func (s *Session) Next(ctx context.Context) (Message, error) {
	for {
		if err := ctx.Err(); err != nil {
			return Message{}, err
		}
		s.mu.Lock()
		if len(s.queue) > 0 {
			m := s.queue[0]
			s.queue[0] = Message{}
			s.queue = s.queue[1:]
			s.mu.Unlock()
			return m, nil
		}
		s.mu.Unlock()
		select {
		case <-ctx.Done():
			return Message{}, ctx.Err()
		case <-s.wake:
		case <-s.done:
			s.mu.Lock()
			queued := len(s.queue) > 0
			s.mu.Unlock()
			if queued {
				continue
			}
			return Message{}, s.failure()
		}
	}
}

// Respond answers a server-initiated approval request without changing its id.
func (s *Session) Respond(id json.RawMessage, result any) error {
	return s.write(map[string]any{"id": id, "result": result})
}

// Reject answers an unsupported server request explicitly.
func (s *Session) Reject(id json.RawMessage, message string) error {
	return s.write(map[string]any{"id": id, "error": map[string]any{"code": -32601, "message": message}})
}
func (s *Session) failure() error { s.mu.Lock(); defer s.mu.Unlock(); return s.readErr }
func (s *Session) write(value any) error {
	raw, err := json.Marshal(value)
	if err != nil {
		return err
	}
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	_, err = s.stdin.Write(append(raw, '\n'))
	return err
}

// SafeMessage removes URLs and bounds protocol diagnostics without echoing credentials.
func SafeMessage(value string) string {
	value = secretPattern.ReplaceAllString(strings.TrimSpace(value), "[REDACTED]")
	value = urlPattern.ReplaceAllString(value, "[URL]")
	value = strings.Join(strings.Fields(value), " ")
	if value == "" {
		return "request failed"
	}
	if len(value) > 240 {
		return value[:240]
	}
	return value
}
func safeRPCMessage(value string) string { return SafeMessage(value) }

// Close terminates this session and unblocks all waiting readers and calls.
func (s *Session) Close() {
	if s == nil {
		return
	}
	s.closeOnce.Do(func() {
		if s.closeTree != nil {
			_ = s.closeTree()
		}
		s.cancel()
		_ = s.stdin.Close()
		if s.cmd.Process != nil {
			_ = s.cmd.Process.Kill()
		}
		_ = s.cmd.Wait()
	})
}
