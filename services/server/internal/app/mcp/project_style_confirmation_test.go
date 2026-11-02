package mcp

import "testing"

func TestConfirmedProjectStyleFlowsIntoGenerationRequest(t *testing.T) {
	record := confirmedGenerationSelectionRecord()
	settings := record.Decision.Values["generation"].(map[string]any)
	settings["projectStyle"] = map[string]any{"mode": "version", "version": "v1", "useReference": true}
	server := &GenerationServer{
		projectID:  "project-a",
		callerMode: GenerationCallerAgent,
		sessionID:  "session-a",
		runID:      "run-a",
		selections: &generationSelectionStoreStub{record: record},
	}
	prepared, required, err := server.prepareAgentGenerationMessage(confirmedGenerationInput(), "project-a")
	if err != nil || !required {
		t.Fatalf("prepare: required=%v err=%v", required, err)
	}
	style := prepared.Request.ProjectStyle
	if style == nil || style.Mode != "version" || style.Version != "v1" || !style.UseReference {
		t.Fatalf("confirmed style = %+v", style)
	}
}
