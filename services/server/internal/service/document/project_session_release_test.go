package document

import "testing"

// Deleting a project used to fail with "close the agent session first" whenever
// the server still held the session transcript open. The releaser hook is what
// stops that agent work, so trashing must always route the cleaned project id
// through it — including the permanently-delete path.
func TestReleaseProjectAgentSessionsForwardsCleanedProjectID(t *testing.T) {
	store := &Service{}
	var released []string
	store.SetProjectSessionReleaser(func(projectID string) {
		released = append(released, projectID)
	})

	store.releaseProjectAgentSessions("  project-1  ")
	store.releaseProjectAgentSessions("")

	if len(released) != 1 || released[0] != "project-1" {
		t.Fatalf("released = %#v, want exactly [project-1]", released)
	}
}

func TestReleaseProjectAgentSessionsWithoutHookIsANoOp(t *testing.T) {
	store := &Service{}
	store.releaseProjectAgentSessions("project-1")
}
