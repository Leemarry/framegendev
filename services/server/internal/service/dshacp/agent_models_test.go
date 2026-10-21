package dshacp

import (
	"context"
	"strings"
	"testing"

	acp "github.com/coder/acp-go-sdk"
)

// fakeCatalogRunner is a CommandRunner that also exposes a profile dump.
type fakeCatalogRunner struct {
	fakeRunner
	dump     string
	dumpErr  error
	dumpCall int
}

func (runner *fakeCatalogRunner) DumpConfig(context.Context) (string, error) {
	runner.dumpCall++
	return runner.dump, runner.dumpErr
}

func TestNewSessionAdvertisesModels(t *testing.T) {
	runner := &fakeCatalogRunner{dump: realProfileDump}
	agent := NewAgent(runner)

	response, err := agent.NewSession(context.Background(), acp.NewSessionRequest{Cwd: t.TempDir()})
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}
	if len(response.ConfigOptions) == 0 {
		t.Fatal("ConfigOptions is empty, want a model selector")
	}
	selectOption := response.ConfigOptions[0].Select
	if selectOption == nil || selectOption.Category == nil {
		t.Fatalf("config option = %#v, want a select with a category", response.ConfigOptions[0])
	}
	if *selectOption.Category != acp.SessionConfigOptionCategoryModel {
		t.Fatalf("category = %q, want model", *selectOption.Category)
	}
	if string(selectOption.CurrentValue) != "deepseek-v4.1-flash" {
		t.Fatalf("current value = %q, want the profile default", selectOption.CurrentValue)
	}
	if selectOption.Options.Ungrouped == nil || len(*selectOption.Options.Ungrouped) != 3 {
		t.Fatalf("options = %#v, want the three profile models", selectOption.Options)
	}
	if runner.dumpCall != 1 {
		t.Fatalf("DumpConfig calls = %d, want the dump cached after the first session", runner.dumpCall)
	}

	if _, err := agent.NewSession(context.Background(), acp.NewSessionRequest{Cwd: t.TempDir()}); err != nil {
		t.Fatalf("second NewSession() error = %v", err)
	}
	if runner.dumpCall != 1 {
		t.Fatalf("DumpConfig calls = %d, want caching across sessions", runner.dumpCall)
	}
}

func TestNewSessionWithoutCatalogSkipsModelSelector(t *testing.T) {
	agent := NewAgent(&fakeRunner{})

	response, err := agent.NewSession(context.Background(), acp.NewSessionRequest{Cwd: t.TempDir()})
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}
	if len(response.ConfigOptions) != 0 {
		t.Fatalf("ConfigOptions = %#v, want none when the runner has no profile dump", response.ConfigOptions)
	}
}

func TestSetSessionConfigOptionStoresModel(t *testing.T) {
	runner := &fakeCatalogRunner{dump: realProfileDump}
	agent := NewAgent(runner)
	response, err := agent.NewSession(context.Background(), acp.NewSessionRequest{Cwd: t.TempDir()})
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}

	_, err = agent.SetSessionConfigOption(context.Background(), acp.SetSessionConfigOptionRequest{
		ValueId: &acp.SetSessionConfigOptionValueId{
			SessionId: response.SessionId,
			ConfigId:  acp.SessionConfigId(modelConfigID),
			Value:     acp.SessionConfigValueId("deepseek-v4-pro"),
		},
	})
	if err != nil {
		t.Fatalf("SetSessionConfigOption() error = %v", err)
	}
	state, ok := agent.session(response.SessionId)
	if !ok {
		t.Fatal("session state disappeared")
	}
	if got := state.selectedModel(); got != "deepseek-v4-pro" {
		t.Fatalf("selectedModel() = %q, want deepseek-v4-pro", got)
	}
}

func TestSetSessionConfigOptionRejectsUnknownModel(t *testing.T) {
	runner := &fakeCatalogRunner{dump: realProfileDump}
	agent := NewAgent(runner)
	response, err := agent.NewSession(context.Background(), acp.NewSessionRequest{Cwd: t.TempDir()})
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}

	_, err = agent.SetSessionConfigOption(context.Background(), acp.SetSessionConfigOptionRequest{
		ValueId: &acp.SetSessionConfigOptionValueId{
			SessionId: response.SessionId,
			ConfigId:  acp.SessionConfigId(modelConfigID),
			Value:     acp.SessionConfigValueId("gpt-9"),
		},
	})
	if err == nil || !strings.Contains(err.Error(), "unknown model") {
		t.Fatalf("err = %v, want an unknown-model error", err)
	}
}

func TestSetSessionConfigOptionIgnoresOtherOptions(t *testing.T) {
	runner := &fakeCatalogRunner{dump: realProfileDump}
	agent := NewAgent(runner)
	response, err := agent.NewSession(context.Background(), acp.NewSessionRequest{Cwd: t.TempDir()})
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}

	if _, err := agent.SetSessionConfigOption(context.Background(), acp.SetSessionConfigOptionRequest{}); err != nil {
		t.Fatalf("SetSessionConfigOption(empty) error = %v", err)
	}
	if _, err := agent.SetSessionConfigOption(context.Background(), acp.SetSessionConfigOptionRequest{
		ValueId: &acp.SetSessionConfigOptionValueId{
			SessionId: response.SessionId,
			ConfigId:  acp.SessionConfigId("reasoning"),
			Value:     acp.SessionConfigValueId("high"),
		},
	}); err != nil {
		t.Fatalf("SetSessionConfigOption(other) error = %v", err)
	}
}

func TestPromptTextKeepsFileReferences(t *testing.T) {
	text := "看下这两个文件"
	linkName := "分镜.md"
	prompt := []acp.ContentBlock{
		{Text: &acp.ContentBlockText{Text: text}},
		{ResourceLink: &acp.ContentBlockResourceLink{
			Name: linkName,
			Uri:  "file:///E:/AI/framegendev/docs/parity/GAP.md",
		}},
		{Resource: &acp.ContentBlockResource{
			Resource: acp.EmbeddedResourceResource{
				TextResourceContents: &acp.TextResourceContents{
					Uri:  "file:///E:/AI/framegendev/AGENTS.md",
					Text: "嵌入内容",
				},
			},
		}},
		{Image: &acp.ContentBlockImage{MimeType: "image/png"}},
	}

	got := promptText(prompt)
	for _, want := range []string{
		text,
		linkName,
		"file:///E:/AI/framegendev/docs/parity/GAP.md",
		"嵌入内容",
		"无法接收内联图片",
	} {
		if !strings.Contains(got, want) {
			t.Fatalf("promptText() = %q, want it to contain %q", got, want)
		}
	}
}

func TestPromptTextSkipsEmptyBlocks(t *testing.T) {
	got := promptText([]acp.ContentBlock{{Text: &acp.ContentBlockText{Text: "   "}}})
	if got != "" {
		t.Fatalf("promptText() = %q, want empty", got)
	}
}
