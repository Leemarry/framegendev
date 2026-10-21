//go:build !windows

package dshacp

import (
	"context"
	"os/exec"
	"path/filepath"
)

// newDSHCommand builds the child process command for one DSH run.
func newDSHCommand(ctx context.Context, command string, args []string) *exec.Cmd {
	return exec.CommandContext(ctx, command, args...)
}

func extOf(command string) string {
	return filepath.Ext(command)
}
