package dshacp

import (
	"os"
	"runtime"
	"strings"
	"testing"

	acp "github.com/coder/acp-go-sdk"
	"gopkg.in/yaml.v3"
)

func httpServer(name, url string) acp.McpServer {
	return acp.McpServer{
		Http: &acp.McpServerHttpInline{
			Headers: []acp.HttpHeader{
				{Name: "Authorization", Value: "Bearer token-1"},
				{Name: "X-MediaGo-Drama-Agent-Bridge-Token", Value: "token-1"},
			},
			Name: name,
			Url:  url,
		},
	}
}

func stdioServer(name, command string) acp.McpServer {
	return acp.McpServer{
		Stdio: &acp.McpServerStdio{
			Args:    []string{"--project", "demo-project"},
			Command: command,
			Env:     []acp.EnvVariable{{Name: "MEDIAGO_MCP_SESSION", Value: "session-1"}},
			Name:    name,
		},
	}
}

func TestMCPServersFromACPMapsHTTPAndStdio(t *testing.T) {
	converted := mcpServersFromACP([]acp.McpServer{
		httpServer("mediago_drama", "http://127.0.0.1:8090/api/v1/mcp/document"),
		stdioServer("mediago_drama_generation", "C:/bin/mediago-generation-mcp.exe"),
	})
	if len(converted) != 2 {
		t.Fatalf("converted = %d servers, want 2", len(converted))
	}

	httpItem := converted[0]
	if httpItem.Transport != dshTransportHTTP {
		t.Fatalf("http transport = %q, want %q", httpItem.Transport, dshTransportHTTP)
	}
	if httpItem.URL != "http://127.0.0.1:8090/api/v1/mcp/document" {
		t.Fatalf("http url = %q", httpItem.URL)
	}
	if httpItem.Headers["Authorization"] != "Bearer token-1" {
		t.Fatalf("http authorization header = %q", httpItem.Headers["Authorization"])
	}
	if httpItem.Command != "" || httpItem.Args != nil {
		t.Fatalf("http server must not carry stdio fields: %#v", httpItem)
	}

	stdioItem := converted[1]
	if stdioItem.Transport != dshTransportStdio {
		t.Fatalf("stdio transport = %q, want %q", stdioItem.Transport, dshTransportStdio)
	}
	if stdioItem.Command != "C:/bin/mediago-generation-mcp.exe" {
		t.Fatalf("stdio command = %q", stdioItem.Command)
	}
	if strings.Join(stdioItem.Args, " ") != "--project demo-project" {
		t.Fatalf("stdio args = %v", stdioItem.Args)
	}
	if stdioItem.Env["MEDIAGO_MCP_SESSION"] != "session-1" {
		t.Fatalf("stdio env = %v", stdioItem.Env)
	}
	if stdioItem.URL != "" || stdioItem.Headers != nil {
		t.Fatalf("stdio server must not carry http fields: %#v", stdioItem)
	}
}

func TestMCPServersFromACPSkipsUnsupportedTransports(t *testing.T) {
	converted := mcpServersFromACP([]acp.McpServer{
		{Sse: &acp.McpServerSseInline{Name: "sse", Url: "http://127.0.0.1:1/sse"}},
		{},
		{Http: &acp.McpServerHttpInline{Name: "empty-url"}},
		{Stdio: &acp.McpServerStdio{Name: "empty-command"}},
		httpServer("mediago_drama", "http://127.0.0.1:8090/mcp"),
	})
	if len(converted) != 1 {
		t.Fatalf("converted = %#v, want only the mountable server", converted)
	}
	if converted[0].ServerName != "mediago_drama" {
		t.Fatalf("server name = %q", converted[0].ServerName)
	}
}

func TestMCPServersFromACPSanitizesAndDedupesNames(t *testing.T) {
	longName := strings.Repeat("a", 40)
	converted := mcpServersFromACP([]acp.McpServer{
		httpServer("mediago drama/1", "http://127.0.0.1:1/mcp"),
		httpServer("mediago drama/1", "http://127.0.0.1:2/mcp"),
		httpServer(longName, "http://127.0.0.1:3/mcp"),
		httpServer("   ", "http://127.0.0.1:4/mcp"),
	})
	names := make([]string, 0, len(converted))
	for _, server := range converted {
		names = append(names, server.ServerName)
		if len(server.ServerName) > dshMCPServerNameLimit {
			t.Fatalf("server name %q exceeds %d chars", server.ServerName, dshMCPServerNameLimit)
		}
		if strings.ContainsAny(server.ServerName, " /") {
			t.Fatalf("server name %q keeps an invalid character", server.ServerName)
		}
	}
	want := []string{"mediago_drama_1", "mediago_drama_1-2", strings.Repeat("a", 32), "mcp"}
	if strings.Join(names, ",") != strings.Join(want, ",") {
		t.Fatalf("names = %v, want %v", names, want)
	}
}

func TestMCPPatchYAMLRoundTrips(t *testing.T) {
	payload, err := mcpPatchYAML(mcpServersFromACP([]acp.McpServer{
		httpServer("mediago_drama", "http://127.0.0.1:8090/api/v1/mcp/document"),
	}))
	if err != nil {
		t.Fatalf("mcpPatchYAML: %v", err)
	}
	// DSH only accepts new profile entries inside an `insert` patch; a bare entry
	// list is an override list and fails with "patch: entry … not found".
	var patches []mcpPatchDocument
	if err := yaml.Unmarshal(payload, &patches); err != nil {
		t.Fatalf("unmarshal patch: %v", err)
	}
	if len(patches) != 1 || len(patches[0].Insert) != 1 {
		t.Fatalf("patches = %#v, want one insert patch with one entry", patches)
	}
	entry := patches[0].Insert[0]
	if entry.ID != "mcp-mediago_drama" {
		t.Fatalf("entry id = %q", entry.ID)
	}
	if entry.Name != dshMCPClientPlugin {
		t.Fatalf("entry name = %q, want %q", entry.Name, dshMCPClientPlugin)
	}
	if entry.Config.Transport != dshTransportHTTP {
		t.Fatalf("transport = %q", entry.Config.Transport)
	}
	if entry.Config.ToolCallTimeoutMs <= 0 {
		t.Fatal("toolCallTimeoutMs must be set so confirmation forms do not time out")
	}
	// The rendered overlay must be plain YAML the CLI can parse: no !!js tags,
	// no anchors, no flow style that hides the headers.
	text := string(payload)
	for _, forbidden := range []string{"!!js", "&", "*"} {
		if strings.Contains(text, forbidden) {
			t.Fatalf("patch contains %q:\n%s", forbidden, text)
		}
	}
	if !strings.Contains(text, "insert:") {
		t.Fatalf("patch must use the insert form:\n%s", text)
	}
	if !strings.Contains(text, "serverName: mediago_drama") {
		t.Fatalf("patch missing serverName:\n%s", text)
	}
}

func TestWriteMCPPatchSkipsWhenNoServers(t *testing.T) {
	path, cleanup, err := writeMCPPatch(nil)
	if err != nil {
		t.Fatalf("writeMCPPatch: %v", err)
	}
	if path != "" {
		t.Fatalf("path = %q, want empty", path)
	}
	cleanup()
}

func TestWriteMCPPatchWritesPrivateOverlay(t *testing.T) {
	path, cleanup, err := writeMCPPatch([]acp.McpServer{
		httpServer("mediago_drama", "http://127.0.0.1:8090/mcp"),
	})
	if err != nil {
		t.Fatalf("writeMCPPatch: %v", err)
	}
	defer cleanup()

	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat patch: %v", err)
	}
	// Windows does not track POSIX permission bits, so only assert the 0600
	// intent where the platform can actually express it.
	if runtime.GOOS != "windows" && info.Mode().Perm() != 0o600 {
		t.Fatalf("patch mode = %v, want 0600 (it carries the bridge token)", info.Mode().Perm())
	}
	content, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read patch: %v", err)
	}
	if !strings.Contains(string(content), "token-1") {
		t.Fatalf("patch should carry the bridge headers:\n%s", content)
	}
}
