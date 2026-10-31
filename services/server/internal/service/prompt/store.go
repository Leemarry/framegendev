package prompt

import (
	"context"
	"errors"

	"github.com/mediago-dev/mediago-drama/services/server/internal/service/prompttemplates"
)

type promptTemplateStore = prompttemplates.Store

var errPromptTemplateStoreNotConfigured = errors.New("prompt template store is not configured")

type unconfiguredPromptTemplateStore struct{}

func (unconfiguredPromptTemplateStore) Load(context.Context) (map[string]prompttemplates.PromptTemplate, error) {
	return nil, errPromptTemplateStoreNotConfigured
}

func (unconfiguredPromptTemplateStore) Get(context.Context, string) (prompttemplates.PromptTemplate, error) {
	return prompttemplates.PromptTemplate{}, errPromptTemplateStoreNotConfigured
}

// SetPromptTemplateStore sets the instruction template store used by runtime prompt rendering.
func SetPromptTemplateStore(store promptTemplateStore) {
	if store == nil {
		return
	}
	prompttemplates.SetActiveStore(store)
}

func currentPromptTemplateStore() promptTemplateStore {
	if store := prompttemplates.ActiveStore(); store != nil {
		return store
	}
	return unconfiguredPromptTemplateStore{}
}
