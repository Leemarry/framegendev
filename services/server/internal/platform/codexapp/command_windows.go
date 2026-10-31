package codexapp

import (
	"context"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
)

func platformCommand(ctx context.Context, executable string, args ...string) *exec.Cmd {
	ext := strings.ToLower(filepath.Ext(executable))
	var cmd *exec.Cmd
	if ext == ".cmd" || ext == ".bat" {
		cmd = exec.CommandContext(ctx, "cmd.exe")
		quoted := []string{syscall.EscapeArg(executable)}
		for _, arg := range args {
			quoted = append(quoted, syscall.EscapeArg(arg))
		}
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CmdLine: "cmd.exe /d /s /c \"" + strings.Join(quoted, " ") + "\""}
	} else if ext == ".ps1" {
		argv := append([]string{"-NoProfile", "-NonInteractive", "-File", executable}, args...)
		cmd = exec.CommandContext(ctx, "powershell.exe", argv...)
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	} else {
		cmd = exec.CommandContext(ctx, executable, args...)
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	}
	return cmd
}
