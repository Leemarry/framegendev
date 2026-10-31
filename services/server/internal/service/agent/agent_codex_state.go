package agent

import (
	"context"
	"fmt"
)

// CodexSessionState returns native thread state without reinterpreting ACP identifiers.
func (s *SessionService) CodexSessionState(sessionID string) (string, string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	session, ok := s.sessions[sessionID]
	if !ok {
		session, ok = s.loadSessionUnlocked(sessionID)
		if ok {
			s.sessions[sessionID] = session
		}
	}
	if !ok {
		return "", ""
	}
	return session.CodexThreadID, session.CodexFingerprint
}

// SetCodexSessionState commits a new binding before any turn may be submitted.
func (s *SessionService) SetCodexSessionState(ctx context.Context, sessionID, threadID, fingerprint string) error {
	if threadID == "" || fingerprint == "" {
		return fmt.Errorf("empty native Codex binding")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	session, ok := s.sessions[sessionID]
	if !ok {
		return fmt.Errorf("agent session not found")
	}
	if s.repo != nil {
		if err := s.repo.SetCodexSessionState(ctx, sessionID, threadID, fingerprint); err != nil {
			return err
		}
	}
	session.CodexThreadID = threadID
	session.CodexFingerprint = fingerprint
	return nil
}

// SetCodexHealthCheck wires the same native source resolver used for real runs.
func (s *AgentBackendService) SetCodexHealthCheck(check func(context.Context) AgentBackendHealth) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.codexHealthCheck = check
}
