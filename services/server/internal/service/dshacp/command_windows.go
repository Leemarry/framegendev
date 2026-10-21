//go:build windows

package dshacp

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
)

// newDSHCommand builds the child process command for one DSH run.
//
// Windows cannot exec .cmd/.bat directly, and routing them through
// `cmd.exe /c` with the default argument escaping breaks as soon as the
// launcher path contains a space (the DSH default install lives under
// "DeepSeek Harness"). The command line is therefore built explicitly.
func newDSHCommand(ctx context.Context, command string, args []string) *exec.Cmd {
	switch strings.ToLower(filepath.Ext(command)) {
	case ".cmd", ".bat":
		comspec := strings.TrimSpace(os.Getenv("COMSPEC"))
		if comspec == "" {
			comspec = "cmd.exe"
		}
		cmd := exec.CommandContext(ctx, comspec)
		cmd.SysProcAttr = &syscall.SysProcAttr{CmdLine: batchCommandLine(command, args)}
		return cmd
	default:
		return exec.CommandContext(ctx, command, args...)
	}
}

// batchCommandLine renders `cmd.exe /c ""<launcher>" <args>..."`, the form that
// survives spaces in the launcher path and in individual arguments.
func batchCommandLine(command string, args []string) string {
	var builder strings.Builder
	builder.WriteString(`/c ""`)
	builder.WriteString(command)
	builder.WriteString(`"`)
	for _, arg := range args {
		builder.WriteString(` "`)
		builder.WriteString(strings.ReplaceAll(arg, `"`, `""`))
		builder.WriteString(`"`)
	}
	builder.WriteString(`"`)
	return builder.String()
}
