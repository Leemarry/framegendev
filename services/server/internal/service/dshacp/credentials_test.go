package dshacp

import (
	"os"
	"path/filepath"
	"testing"
)

func TestParseAPIKeyEnvNames(t *testing.T) {
	config := `- id: llm-pi-ai
  config:
    providers:
      sub2api:
        apiKeyEnv: SUB2API_API_KEY
        models:
          - id: deepseek-v4-flash
      relay:
        apiKeyEnv: RELAY_API_KEY
      local:
        apiKeyEnv: "SUB2API_API_KEY"
`
	names := ParseAPIKeyEnvNames(config)

	want := []string{"SUB2API_API_KEY", "RELAY_API_KEY"}
	if len(names) != len(want) {
		t.Fatalf("names = %#v, want %#v", names, want)
	}
	for index, name := range want {
		if names[index] != name {
			t.Fatalf("names[%d] = %q, want %q", index, names[index], name)
		}
	}
}

func TestParseAPIKeyEnvNamesWithoutProviders(t *testing.T) {
	if names := ParseAPIKeyEnvNames("- id: jobs\n  config: {}\n"); len(names) != 0 {
		t.Fatalf("names = %#v, want none", names)
	}
}

func TestReadCredentialRefsTopLevel(t *testing.T) {
	home := t.TempDir()
	writeCredentials(t, home, `version: 1
records:
  client-connection/browser-session:
    kind: grant
    payload:
      version: 1
      secret: abc
refs:
  SUB2API_API_KEY: sk-test-123
  DEEPSEEK_API_KEY: sk-deep-456
`)

	refs := readCredentialRefs(home)

	if refs["SUB2API_API_KEY"] != "sk-test-123" {
		t.Fatalf("SUB2API_API_KEY = %q, want sk-test-123", refs["SUB2API_API_KEY"])
	}
	if refs["DEEPSEEK_API_KEY"] != "sk-deep-456" {
		t.Fatalf("DEEPSEEK_API_KEY = %q, want sk-deep-456", refs["DEEPSEEK_API_KEY"])
	}
	if len(refs) != 2 {
		t.Fatalf("refs = %#v, want only the two ref entries", refs)
	}
}

func TestReadCredentialRefsNestedInRecord(t *testing.T) {
	home := t.TempDir()
	writeCredentials(t, home, `version: 1
records:
  llm:
    kind: env
    payload:
      refs:
        SUB2API_API_KEY: sk-nested-789
`)

	refs := readCredentialRefs(home)
	if refs["SUB2API_API_KEY"] != "sk-nested-789" {
		t.Fatalf("SUB2API_API_KEY = %q, want sk-nested-789", refs["SUB2API_API_KEY"])
	}
}

func TestResolveCredentialsPrefersEnvironment(t *testing.T) {
	home := t.TempDir()
	writeCredentials(t, home, "refs:\n  SUB2API_API_KEY: from-file\n")

	env := map[string]string{"SUB2API_API_KEY": "from-env"}
	resolved := resolveCredentials(home, []string{"SUB2API_API_KEY"}, func(name string) string {
		return env[name]
	})

	if len(resolved) != 0 {
		t.Fatalf("resolved = %#v, want nothing because the env already has it", resolved)
	}
}

func TestResolveCredentialsFallsBackToStore(t *testing.T) {
	home := t.TempDir()
	writeCredentials(t, home, "refs:\n  SUB2API_API_KEY: from-file\n")

	resolved := resolveCredentials(home, []string{"SUB2API_API_KEY", "OTHER_KEY"}, func(string) string {
		return ""
	})

	if resolved["SUB2API_API_KEY"] != "from-file" {
		t.Fatalf("SUB2API_API_KEY = %q, want from-file", resolved["SUB2API_API_KEY"])
	}
	if _, ok := resolved["OTHER_KEY"]; ok {
		t.Fatalf("resolved = %#v, want OTHER_KEY to stay unresolved", resolved)
	}
}

func TestResolveCredentialsWithoutStore(t *testing.T) {
	resolved := resolveCredentials(t.TempDir(), []string{"SUB2API_API_KEY"}, func(string) string {
		return ""
	})

	if len(resolved) != 0 {
		t.Fatalf("resolved = %#v, want nothing when no credential file exists", resolved)
	}
}

func writeCredentials(t *testing.T, home string, content string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(home, ".credentials.yaml"), []byte(content), 0o600); err != nil {
		t.Fatalf("writing credentials: %v", err)
	}
}
