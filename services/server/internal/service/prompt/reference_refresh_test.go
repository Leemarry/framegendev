package prompt

import (
	"fmt"
	"strings"
	"testing"
)

func TestReferenceIndexAllowsTextOnlySiblingStates(t *testing.T) {
	doc := AgentDocumentContext{ID: "characters", Category: "character", Content: "<!-- section-id: section_teen -->\n## 高中\n人物设定\n<!-- section-id: section_adult -->\n## 成年\n同一人"}
	items := buildReferenceIndexItems(AgentRunRequest{Document: &doc, Documents: []AgentDocumentContext{doc}})
	if len(items) != 2 {
		t.Fatalf("items=%#v", items)
	}
	if !strings.Contains(BuildReferenceIndexPrompt([]AgentDocumentContext{doc}), "mention://characters/section_teen") {
		t.Fatal("missing text-only sibling reference")
	}
}

func TestLiveReferenceIndexIncludesResourcesAfterInitialLimit(t *testing.T) {
	var body strings.Builder
	for i := 0; i < 125; i++ {
		fmt.Fprintf(&body, "<!-- section-id: section_%d -->\n## 人物%d\n文字\n", i, i)
	}
	text := BuildReferenceIndexPrompt([]AgentDocumentContext{{ID: "characters", Category: "character", Content: body.String()}})
	if !strings.Contains(text, "section_124") {
		t.Fatal("live index silently dropped late resources")
	}
}
