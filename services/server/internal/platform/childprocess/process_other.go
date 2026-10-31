//go:build !windows

package childprocess

import "os/exec"

// Start launches a child process and returns its optional process-tree cleanup.
func Start(cmd *exec.Cmd) (func() error, error) { return nil, cmd.Start() }
