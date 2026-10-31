package dshacp

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"

	acp "github.com/coder/acp-go-sdk"
)

// TestModelPickerShapeAgainstInstalledHarness prints what the real profile makes
// the picker look like. It is opt-in and asserts only structural invariants, so
// it stays valid as the machine's profiles change.
func TestModelPickerShapeAgainstInstalledHarness(t *testing.T) {
	dshCLI := strings.TrimSpace(os.Getenv("DSH_CLI"))
	if dshCLI == "" {
		t.Skip("set DSH_CLI to inspect the picker against the real harness")
	}
	runner := &CLIRunner{Command: dshCLI, Profile: "headless", Home: strings.TrimSpace(os.Getenv("DSH_HOME"))}
	agent := NewAgent(runner)
	ctx := context.Background()

	response, err := agent.NewSession(ctx, acp.NewSessionRequest{Cwd: t.TempDir()})
	if err != nil {
		t.Fatalf("NewSession: %v", err)
	}
	modelOption := findConfigOption(response.ConfigOptions, modelConfigID)
	if modelOption == nil || modelOption.Select == nil {
		t.Fatalf("config options = %#v, want a model picker", response.ConfigOptions)
	}
	if modelOption.Select.Options.Grouped == nil {
		t.Fatal("model picker is ungrouped, the vendor column cannot be built")
	}
	groups := *modelOption.Select.Options.Grouped
	if len(groups) < 2 {
		t.Fatalf("groups = %d, want every configured provider listed", len(groups))
	}
	t.Logf("current = %s", modelOption.Select.CurrentValue)
	for _, group := range groups {
		names := make([]string, 0, len(group.Options))
		for _, option := range group.Options {
			route, _ := SplitPickerValue(string(option.Value))
			if route != string(group.Group) {
				t.Fatalf("option %q grouped under %q", option.Value, group.Group)
			}
			marker := ""
			if option.Description != nil {
				marker = " [" + *option.Description + "]"
			}
			names = append(names, string(option.Value)+marker)
		}
		t.Logf("provider %-12s %-24s %v", group.Group, group.Name, names)
	}

	if effort := findConfigOption(response.ConfigOptions, effortConfigID); effort != nil && effort.Select != nil {
		levels := make([]string, 0)
		if effort.Select.Options.Ungrouped != nil {
			for _, option := range *effort.Select.Options.Ungrouped {
				levels = append(levels, fmt.Sprintf("%s=%s", option.Value, option.Name))
			}
		}
		t.Logf("reasoning current = %s levels = %v", effort.Select.CurrentValue, levels)
	} else {
		t.Log("reasoning control absent: the selected model declares no levels")
	}
}
