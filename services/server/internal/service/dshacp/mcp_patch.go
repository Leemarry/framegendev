package dshacp

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	acp "github.com/coder/acp-go-sdk"
	"gopkg.in/yaml.v3"
)

// dshMCPClientPlugin is the DSH profile entry that bridges an external MCP
// server into the model's tool list. Each configured server becomes one entry.
const dshMCPClientPlugin = "@deepseek-ai/dsh-mcp-client"

// dshMCPServerNameLimit mirrors the plugin's serverName constraint, which also
// bounds the tool namespace the model sees (mcp__<serverName>__<tool>).
const dshMCPServerNameLimit = 32

// dshMCPToolCallTimeout is deliberately generous. MediaGo's confirmation tools
// (ask_user_form / await_user_selection) block until the user answers, which
// routinely outlives the plugin's 60s default and would otherwise surface as a
// spurious tool failure mid-form.
const dshMCPToolCallTimeout = 15 * time.Minute

// DSH transport names accepted by @deepseek-ai/dsh-mcp-client.
const (
	dshTransportHTTP  = "streamable-http"
	dshTransportStdio = "stdio"
)

// dshMCPServer is one ACP MCP server flattened into the shape DSH can mount.
type dshMCPServer struct {
	ServerName string
	Transport  string
	URL        string
	Headers    map[string]string
	Command    string
	Args       []string
	Env        map[string]string
}

// mcpServersFromACP converts the ACP session's MCP servers into DSH entries.
// SSE and ACP-hosted servers have no DSH equivalent and are dropped: MediaGo
// always publishes its document and generation servers as HTTP or stdio.
func mcpServersFromACP(servers []acp.McpServer) []dshMCPServer {
	converted := make([]dshMCPServer, 0, len(servers))
	usedNames := map[string]bool{}
	for _, server := range servers {
		var item dshMCPServer
		switch {
		case server.Http != nil:
			url := strings.TrimSpace(server.Http.Url)
			if url == "" {
				continue
			}
			item = dshMCPServer{
				Headers:    headerMap(server.Http.Headers),
				ServerName: server.Http.Name,
				Transport:  dshTransportHTTP,
				URL:        url,
			}
		case server.Stdio != nil:
			command := strings.TrimSpace(server.Stdio.Command)
			if command == "" {
				continue
			}
			item = dshMCPServer{
				Args:       append([]string{}, server.Stdio.Args...),
				Command:    command,
				Env:        envMap(server.Stdio.Env),
				ServerName: server.Stdio.Name,
				Transport:  dshTransportStdio,
			}
		default:
			continue
		}
		item.ServerName = uniqueMCPServerName(item.ServerName, usedNames)
		converted = append(converted, item)
	}
	return converted
}

func headerMap(headers []acp.HttpHeader) map[string]string {
	if len(headers) == 0 {
		return nil
	}
	values := make(map[string]string, len(headers))
	for _, header := range headers {
		name := strings.TrimSpace(header.Name)
		if name == "" {
			continue
		}
		values[name] = header.Value
	}
	if len(values) == 0 {
		return nil
	}
	return values
}

func envMap(variables []acp.EnvVariable) map[string]string {
	if len(variables) == 0 {
		return nil
	}
	values := make(map[string]string, len(variables))
	for _, variable := range variables {
		name := strings.TrimSpace(variable.Name)
		if name == "" {
			continue
		}
		values[name] = variable.Value
	}
	if len(values) == 0 {
		return nil
	}
	return values
}

// uniqueMCPServerName keeps serverName within the plugin's charset and length
// limits and makes it unique across one patch, as the plugin rejects duplicates.
func uniqueMCPServerName(raw string, used map[string]bool) string {
	name := sanitizeMCPServerName(raw)
	candidate := name
	for index := 2; used[candidate]; index++ {
		suffix := fmt.Sprintf("-%d", index)
		base := name
		if len(base)+len(suffix) > dshMCPServerNameLimit {
			base = base[:dshMCPServerNameLimit-len(suffix)]
		}
		candidate = base + suffix
	}
	used[candidate] = true
	return candidate
}

func sanitizeMCPServerName(raw string) string {
	builder := strings.Builder{}
	for _, symbol := range strings.TrimSpace(raw) {
		switch {
		case symbol >= 'a' && symbol <= 'z',
			symbol >= 'A' && symbol <= 'Z',
			symbol >= '0' && symbol <= '9',
			symbol == '_', symbol == '-':
			builder.WriteRune(symbol)
		default:
			builder.WriteRune('_')
		}
	}
	name := builder.String()
	if name == "" {
		name = "mcp"
	}
	if len(name) > dshMCPServerNameLimit {
		name = name[:dshMCPServerNameLimit]
	}
	return name
}

// mcpPatchEntry is one DSH profile entry; field order here is the field order in
// the generated YAML, which keeps the overlay readable and diffable.
type mcpPatchEntry struct {
	ID     string         `yaml:"id"`
	Name   string         `yaml:"name"`
	Config mcpPatchConfig `yaml:"config"`
}

// mcpPatchDocument is the overlay root. DSH applies a patch list to the composed
// profile and a bare entry can only *override* an existing id, so every batch of
// new entries travels inside one `insert` patch.
type mcpPatchDocument struct {
	Insert []mcpPatchEntry `yaml:"insert"`
}

type mcpPatchConfig struct {
	ServerName        string            `yaml:"serverName"`
	Transport         string            `yaml:"transport"`
	URL               string            `yaml:"url,omitempty"`
	Headers           map[string]string `yaml:"headers,omitempty"`
	Command           string            `yaml:"command,omitempty"`
	Args              []string          `yaml:"args,omitempty"`
	Env               map[string]string `yaml:"env,omitempty"`
	ToolCallTimeoutMs int64             `yaml:"toolCallTimeoutMs,omitempty"`
}

// dshMCPPatchEntries renders one plugin entry per server.
func dshMCPPatchEntries(servers []dshMCPServer) []mcpPatchEntry {
	entries := make([]mcpPatchEntry, 0, len(servers))
	for _, server := range servers {
		entries = append(entries, mcpPatchEntry{
			ID:   "mcp-" + server.ServerName,
			Name: dshMCPClientPlugin,
			Config: mcpPatchConfig{
				Args:              server.Args,
				Command:           server.Command,
				Env:               server.Env,
				Headers:           server.Headers,
				ServerName:        server.ServerName,
				ToolCallTimeoutMs: int64(dshMCPToolCallTimeout / time.Millisecond),
				Transport:         server.Transport,
				URL:               server.URL,
			},
		})
	}
	return entries
}

// mcpPatchYAML renders the overlay consumed by `dsh --patch`. The new entries
// must be wrapped in `insert`: a plain entry list is treated as an override list
// and the CLI rejects unknown ids with "patch: entry … not found".
func mcpPatchYAML(servers []dshMCPServer) ([]byte, error) {
	document := []mcpPatchDocument{{Insert: dshMCPPatchEntries(servers)}}
	payload, err := yaml.Marshal(document)
	if err != nil {
		return nil, fmt.Errorf("rendering mcp patch: %w", err)
	}
	return payload, nil
}

// writeMCPPatch writes the MCP overlay for one run. It returns an empty path and
// a no-op cleanup when there is nothing to mount, so callers can append the
// patch unconditionally.
func writeMCPPatch(servers []acp.McpServer) (string, func(), error) {
	converted := mcpServersFromACP(servers)
	if len(converted) == 0 {
		return "", func() {}, nil
	}
	payload, err := mcpPatchYAML(converted)
	if err != nil {
		return "", func() {}, err
	}
	dir, err := os.MkdirTemp("", "dsh-mcp-patch-")
	if err != nil {
		return "", func() {}, fmt.Errorf("creating mcp patch dir: %w", err)
	}
	cleanup := func() { _ = os.RemoveAll(dir) }
	path := filepath.Join(dir, "mcp.yml")
	// 0600: the overlay carries the agent bridge token in the request headers.
	if err := os.WriteFile(path, payload, 0o600); err != nil {
		cleanup()
		return "", func() {}, fmt.Errorf("writing mcp patch: %w", err)
	}
	return path, cleanup, nil
}
