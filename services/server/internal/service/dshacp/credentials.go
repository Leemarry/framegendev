package dshacp

import (
	"context"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// credentialRefsKey is the map key that DSH's credential file uses for
// environment-style secrets.
const credentialRefsKey = "refs"

// ParseAPIKeyEnvNames collects the environment variable names that the profile
// requires for authentication (`apiKeyEnv: NAME` on each provider).
func ParseAPIKeyEnvNames(config string) []string {
	names := make([]string, 0, 4)
	seen := map[string]struct{}{}
	for _, raw := range strings.Split(config, "\n") {
		line := strings.TrimRight(raw, "\r")
		trimmed := strings.TrimSpace(line)
		if !strings.HasPrefix(trimmed, "apiKeyEnv:") {
			continue
		}
		name := unquoteYAML(strings.TrimSpace(strings.TrimPrefix(trimmed, "apiKeyEnv:")))
		if name == "" {
			continue
		}
		if _, ok := seen[name]; ok {
			continue
		}
		seen[name] = struct{}{}
		names = append(names, name)
	}
	return names
}

// credentialEnv returns the extra environment entries that let the child find
// the relay keys the profile asks for. Names only are logged, never values.
func (runner *CLIRunner) credentialEnv(ctx context.Context) []string {
	dump, err := runner.DumpConfig(ctx)
	if err != nil || strings.TrimSpace(dump) == "" {
		return nil
	}
	names := ParseAPIKeyEnvNames(dump)
	secrets := resolveCredentials(dshHome(runner.Home), names, os.Getenv)
	if len(secrets) == 0 {
		return nil
	}
	entries := make([]string, 0, len(secrets))
	for name, value := range secrets {
		entries = append(entries, name+"="+value)
	}
	sort.Strings(entries)
	resolvedNames := make([]string, 0, len(secrets))
	for name := range secrets {
		resolvedNames = append(resolvedNames, name)
	}
	sort.Strings(resolvedNames)
	runner.logf("dsh credentials taken from DSH credential store: %s", strings.Join(resolvedNames, ", "))
	return entries
}

// resolveCredentials returns the secrets the child process needs that the
// current environment does not already provide. DSH's desktop app stores relay
// keys in its credential file; headless does not read every historical format
// of that file, so the adapter hands them over explicitly. Without this the
// project fails with MISSING_CREDENTIAL even though the local harness works.
//
// Values are never logged; only the names and their source are.
func resolveCredentials(home string, names []string, lookupEnv func(string) string) map[string]string {
	resolved := make(map[string]string, len(names))
	if len(names) == 0 {
		return resolved
	}
	fromFile := readCredentialRefs(home)
	for _, name := range names {
		if value := strings.TrimSpace(lookupEnv(name)); value != "" {
			continue
		}
		if value := strings.TrimSpace(fromFile[name]); value != "" {
			resolved[name] = value
		}
	}
	return resolved
}

// credentialResolver returns the predicate that decides whether one apiKeyEnv
// can be resolved. The run path and the self-check both use it, so a route the
// check calls usable is exactly a route a turn can authenticate with.
func credentialResolver(home string) func(string) bool {
	store := readCredentialRefs(dshHome(home))
	return func(apiKeyEnv string) bool {
		if strings.TrimSpace(apiKeyEnv) == "" {
			return true
		}
		if strings.TrimSpace(os.Getenv(apiKeyEnv)) != "" {
			return true
		}
		return strings.TrimSpace(store[apiKeyEnv]) != ""
	}
}

// dshHome reports the DSH home directory. It holds both the credential file and
// the desktop profile the project follows for its providers.
func dshHome(configured string) string {
	if home := strings.TrimSpace(configured); home != "" {
		return home
	}
	userHome, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(userHome, ".dsh")
}

// readCredentialRefs reads the `refs` map out of the DSH credential file.
// The file is a small YAML document; parsing the two shapes DSH has used
// (top-level refs, and refs nested under records[*].payload) avoids pulling a
// YAML dependency into the adapter.
func readCredentialRefs(home string) map[string]string {
	refs := map[string]string{}
	if home == "" {
		return refs
	}
	raw, err := os.ReadFile(filepath.Join(home, ".credentials.yaml"))
	if err != nil {
		return refs
	}
	refsIndent := -1
	for _, line := range strings.Split(string(raw), "\n") {
		line = strings.TrimRight(line, "\r")
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		indent := len(line) - len(strings.TrimLeft(line, " "))
		if trimmed == credentialRefsKey+":" {
			refsIndent = indent
			continue
		}
		if refsIndent < 0 {
			continue
		}
		if indent <= refsIndent {
			refsIndent = -1
			continue
		}
		name, value, ok := strings.Cut(trimmed, ":")
		if !ok {
			continue
		}
		name = unquoteYAML(name)
		value = unquoteYAML(value)
		if name == "" || value == "" {
			continue
		}
		refs[name] = value
	}
	return refs
}
