package agent

import (
	"context"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/services/server/internal/service/prompttemplates"
)

// fakePromptStore serves the two internal templates this package resolves so the
// tests can prove overrides reach the runtime and empty stores fall back.
type fakePromptStore struct {
	templates map[string]string
}

func (store fakePromptStore) Load(context.Context) (map[string]prompttemplates.PromptTemplate, error) {
	loaded := make(map[string]prompttemplates.PromptTemplate, len(store.templates))
	for id, content := range store.templates {
		loaded[id] = prompttemplates.PromptTemplate{ID: id, Content: content}
	}
	return loaded, nil
}

func (store fakePromptStore) Get(_ context.Context, id string) (prompttemplates.PromptTemplate, error) {
	return prompttemplates.PromptTemplate{ID: id, Content: store.templates[id]}, nil
}

func TestDefaultAgentPersonaUsesAppliedTemplate(t *testing.T) {
	prompttemplates.SetActiveStore(fakePromptStore{templates: map[string]string{
		agentPersonaTemplateID: "自定义身份短句",
	}})
	t.Cleanup(func() { prompttemplates.SetActiveStore(nil) })

	if got := DefaultAgentPersona(); got != "自定义身份短句" {
		t.Fatalf("DefaultAgentPersona() = %q, want the applied override", got)
	}
}

func TestDefaultAgentPersonaFallsBackToBuiltIn(t *testing.T) {
	prompttemplates.SetActiveStore(nil)

	if got := DefaultAgentPersona(); !strings.Contains(got, "本地工作区 Agent") {
		t.Fatalf("DefaultAgentPersona() = %q, want the built-in persona", got)
	}
}

func TestAgentSessionTitlePromptUsesAppliedTemplate(t *testing.T) {
	prompttemplates.SetActiveStore(fakePromptStore{templates: map[string]string{
		sessionTitleTemplateID: "生成标题：",
	}})
	t.Cleanup(func() { prompttemplates.SetActiveStore(nil) })

	prompt := AgentSessionTitlePrompt("写一集追逐戏")
	if !strings.HasPrefix(prompt, "生成标题：") || !strings.HasSuffix(prompt, "写一集追逐戏") {
		t.Fatalf("AgentSessionTitlePrompt() = %q, want override then user task", prompt)
	}
}

func TestAgentSessionTitlePromptFallsBackToBuiltIn(t *testing.T) {
	prompttemplates.SetActiveStore(nil)

	prompt := AgentSessionTitlePrompt("写一集追逐戏")
	if !strings.Contains(prompt, "中文历史会话标题") || !strings.HasSuffix(prompt, "写一集追逐戏") {
		t.Fatalf("AgentSessionTitlePrompt() = %q, want built-in instructions then user task", prompt)
	}
}
