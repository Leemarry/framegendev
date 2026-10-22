package domain

import "strings"

// AgentRunStatusIsTerminal reports whether a persisted agent run status means the
// run is already over, so nothing will ever resume it.
//
// This is the single definition of "this run is dead". It used to live only in
// the selection service, but the attention feed needs the same answer: a pending
// confirmation whose run is over must be shown as expired instead of actionable.
// Two copies of this set would drift and one screen would keep offering a
// confirmation that can no longer be accepted.
func AgentRunStatusIsTerminal(status string) bool {
	switch strings.TrimSpace(status) {
	case "completed", "failed", "cancelled", "finished", "interrupted", "paused":
		return true
	default:
		return false
	}
}
