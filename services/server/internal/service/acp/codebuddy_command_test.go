package acp

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
)

func TestBackendResolutionFailureStopsRunAndProbe(t *testing.T) {
	want := errors.New("请选择官方独立 CLI")
	runner := &acpAgentRunner{}
	runner.SetBackendSelectionProvider(func() (string, []string, error) {
		return "codebuddy", []string{"must-not-start", "--acp"}, want
	})
	if _, err := runner.Run(context.Background(), agentRunRequest{}, func(agentEvent) {}); !errors.Is(err, want) {
		t.Fatalf("run error = %v", err)
	}
	if _, err := runner.InspectSessionConfig(context.Background(), "", ""); !errors.Is(err, want) {
		t.Fatalf("probe error = %v", err)
	}
}

func TestCodeBuddyACPCommandIdentity(t *testing.T) {
	tests := []struct {
		command string
		args    []string
		want    string
	}{
		{command: "node", args: []string{"/agent/codebuddy/bin/codebuddy", "--acp"}, want: "codebuddy"},
		{command: "codebuddy", args: []string{"--acp"}, want: "codebuddy"},
		{command: filepath.Join(t.TempDir(), "codebuddy", "custom"), args: nil, want: ""},
		{command: "node", args: []string{"/agent/other", "--acp"}, want: ""},
		{command: "node", args: []string{"/agent/codebuddy/bin/codebuddy", "--help"}, want: ""},
	}
	for _, test := range tests {
		if got := acpAgentIDForCommand(test.command, test.args); got != test.want {
			t.Errorf("acpAgentIDForCommand(%q, %q) = %q, want %q", test.command, test.args, got, test.want)
		}
	}
}

func TestBackendSelectionUsesDeclaredIdentityForCustomManifest(t *testing.T) {
	path := filepath.Join(t.TempDir(), "codebuddy", "custom")
	provider := &recordingProcessConfigProvider{}
	runner := &acpAgentRunner{processConfigProvider: provider}
	runner.SetBackendSelectionProvider(func() (string, []string, error) {
		return "codebuddy", []string{path, "--acp"}, nil
	})
	command, args, id, err := runner.activeCommandArgv()
	if err != nil || command != path || len(args) != 1 || args[0] != "--acp" || id != "codebuddy" {
		t.Fatalf("CodeBuddy snapshot = %q %#v %q", command, args, id)
	}
	if _, err := runner.prepareProcessConfig(context.Background(), id, agentRunRequest{}); err != nil {
		t.Fatal(err)
	}
	if len(provider.requests) != 1 || provider.requests[0].AgentID != "codebuddy" {
		t.Fatalf("provider requests = %#v, want declared CodeBuddy identity", provider.requests)
	}

	runner.SetBackendSelectionProvider(func() (string, []string, error) {
		return "custom", []string{path, "--acp"}, nil
	})
	command, args, id, err = runner.activeCommandArgv()
	if err != nil || command != path || len(args) != 1 || args[0] != "--acp" || id != "" {
		t.Fatalf("custom snapshot = %q %#v %q", command, args, id)
	}
	if _, err := runner.prepareProcessConfig(context.Background(), id, agentRunRequest{}); err != nil {
		t.Fatal(err)
	}
	if len(provider.requests) != 1 {
		t.Fatalf("custom backend unexpectedly received CodeBuddy config: %#v", provider.requests)
	}
	if acpSelectedBackendIdentity("codebuddy", command, args) == acpSelectedBackendIdentity("", command, args) {
		t.Fatal("different backend selections must not share an instruction fingerprint")
	}
}
