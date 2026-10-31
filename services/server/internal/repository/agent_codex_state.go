package repository

import (
	"context"
	"fmt"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
)

// SetCodexSessionState updates only additive native binding columns, preserving all legacy data.
func (r *AgentSessionRepository) SetCodexSessionState(ctx context.Context, sessionID, threadID, fingerprint string) error {
	result := r.db.WithContext(ctx).Model(&domain.AgentSessionModel{}).Where("session_id = ?", sessionID).Updates(map[string]any{"codex_thread_id": threadID, "codex_fingerprint": fingerprint})
	if result.Error != nil {
		return fmt.Errorf("persisting native Codex binding: %w", result.Error)
	}
	if result.RowsAffected != 1 {
		return fmt.Errorf("native Codex session binding target not found")
	}
	return nil
}
