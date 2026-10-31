package dshacp

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"
)

// TestEndToEndReasoningOverrideWithRealDSH proves the overlay the adapter writes
// for a reasoning choice is accepted by the real harness.
//
// The model/level pair travels as an agent-default-model patch, and that
// plugin validates its config: a wrong key or a level the route does not
// declare makes the whole run fail with a validation error rather than
// degrading quietly. So this test is what keeps the picker from being
// decorative.
func TestEndToEndReasoningOverrideWithRealDSH(t *testing.T) {
	dshCLI := strings.TrimSpace(os.Getenv("DSH_CLI"))
	profile := strings.TrimSpace(os.Getenv("DSH_PROFILE_REASONING"))
	if dshCLI == "" || profile == "" {
		t.Skip("set DSH_CLI and DSH_PROFILE_REASONING to run the reasoning-override check")
	}

	// CLIRunner strips inherited DSH_* variables, so the home must be passed
	// explicitly or the child looks in a different profile root than the shell.
	home := strings.TrimSpace(os.Getenv("DSH_HOME"))
	runner := &CLIRunner{
		Command: dshCLI,
		Profile: profile,
		Home:    home,
		Stderr:  os.Stderr,
	}
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()

	// Read the catalog the way the adapter does, then ask for a real turn at
	// one of the levels the selected model actually declares.
	catalog := ParseCatalog(mustDump(t, ctx, runner))
	selection, ok := SelectProvider(catalog, credentialResolver(""))
	if !ok {
		t.Fatal("no usable provider in the profile, cannot exercise the reasoning overlay")
	}
	provider, found := catalog.provider(selection.Route)
	if !found {
		t.Fatalf("selected route %q is not declared", selection.Route)
	}
	model, found := modelByID(provider.Models, selection.Model)
	if !found {
		t.Fatalf("selected model %q is not declared by %q", selection.Model, selection.Route)
	}
	if len(model.Efforts) == 0 {
		t.Skipf("model %q declares no reasoning levels, nothing to override", model.ID)
	}
	level := model.Efforts[len(model.Efforts)-1]

	var text strings.Builder
	outcome, err := runner.Run(ctx, RunRequest{
		Cwd:           t.TempDir(),
		Task:          "只回复两个字：收到",
		Model:         selection.Model,
		ModelProvider: selection.Route,
		Reasoning:     level,
		MCPServers:    nil,
	}, func(event Event) error {
		if event.Text != "" {
			text.WriteString(event.Text)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("run with reasoning=%q failed, the overlay was rejected: %v", level, err)
	}
	if outcome.Events == 0 {
		t.Fatal("run produced no events")
	}
}

// mustDump reads the profile dump or fails the test.
func mustDump(t *testing.T, ctx context.Context, runner ProfileCatalog) string {
	t.Helper()
	dump, err := runner.DumpConfig(ctx)
	if err != nil {
		t.Fatalf("dump-config: %v", err)
	}
	if strings.TrimSpace(dump) == "" {
		t.Fatal("dump-config returned nothing")
	}
	return dump
}
