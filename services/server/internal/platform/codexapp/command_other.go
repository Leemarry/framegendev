//go:build !windows

package codexapp

import (
	"context"
	"os/exec"
)

func platformCommand(ctx context.Context, executable string, args ...string) *exec.Cmd {
	return exec.CommandContext(ctx, executable, args...)
}
