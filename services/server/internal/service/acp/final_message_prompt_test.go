package acp

import (
	"context"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/services/server/internal/service/prompttemplates"
)

// fakePromptStore answers the final-message template so the test can prove the
// 收尾 prompt is read from the applied content.
type fakePromptStore struct {
	content string
}

func (store fakePromptStore) Load(context.Context) (map[string]prompttemplates.PromptTemplate, error) {
	return map[string]prompttemplates.PromptTemplate{
		agentFinalMessageTemplateID: {ID: agentFinalMessageTemplateID, Content: store.content},
	}, nil
}

func (store fakePromptStore) Get(context.Context, string) (prompttemplates.PromptTemplate, error) {
	return prompttemplates.PromptTemplate{ID: agentFinalMessageTemplateID, Content: store.content}, nil
}

func TestBuildACPFinalMessagePromptUsesAppliedTemplate(t *testing.T) {
	prompttemplates.SetActiveStore(fakePromptStore{content: "自定义收尾提示"})
	t.Cleanup(func() { prompttemplates.SetActiveStore(nil) })

	if got := buildACPFinalMessagePrompt(); got != "自定义收尾提示" {
		t.Fatalf("buildACPFinalMessagePrompt() = %q, want the applied override", got)
	}
}

func TestBuildACPFinalMessagePromptFallsBackToBuiltIn(t *testing.T) {
	prompttemplates.SetActiveStore(nil)

	prompt := buildACPFinalMessagePrompt()
	for _, want := range []string{"最终回复", "不要调用工具", "用户最后一条消息"} {
		if !strings.Contains(prompt, want) {
			t.Fatalf("prompt = %q, want %q", prompt, want)
		}
	}
}
