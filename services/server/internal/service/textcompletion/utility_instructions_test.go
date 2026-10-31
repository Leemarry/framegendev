package textcompletion

import (
	"context"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/services/server/internal/service/prompttemplates"
)

// fakePromptStore serves one overridden template so the test can prove the
// runtime reads the applied content instead of the compiled default.
type fakePromptStore struct {
	content string
}

func (store fakePromptStore) Load(context.Context) (map[string]prompttemplates.PromptTemplate, error) {
	return map[string]prompttemplates.PromptTemplate{
		"TEXT_UTILITY": {ID: "TEXT_UTILITY", Content: store.content},
	}, nil
}

func (store fakePromptStore) Get(context.Context, string) (prompttemplates.PromptTemplate, error) {
	return prompttemplates.PromptTemplate{ID: "TEXT_UTILITY", Content: store.content}, nil
}

func TestCodexBackendUsesAppliedUtilityInstruction(t *testing.T) {
	prompttemplates.SetActiveStore(fakePromptStore{content: "自定义工具约束"})
	t.Cleanup(func() { prompttemplates.SetActiveStore(nil) })

	if got := utilityInstructions(); got != "自定义工具约束" {
		t.Fatalf("utilityInstructions() = %q, want the applied override", got)
	}
}

func TestUtilityInstructionsFallBackToBuiltInContract(t *testing.T) {
	prompttemplates.SetActiveStore(nil)

	instructions := utilityInstructions()
	for _, want := range []string{"text-only utility task", "Do not inspect files"} {
		if !strings.Contains(instructions, want) {
			t.Fatalf("utilityInstructions() = %q, want %q", instructions, want)
		}
	}
}
