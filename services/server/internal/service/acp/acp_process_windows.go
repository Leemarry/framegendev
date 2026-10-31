package acp

import (
	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/childprocess"
	"golang.org/x/sys/windows"
	"os/exec"
)

func startACPProcess(cmd *exec.Cmd) (func() error, error) { return childprocess.Start(cmd) }
func closeACPWindowsHandle(handle windows.Handle) {
	if err := windows.CloseHandle(handle); err != nil {
		acpLog().Warn("closing Windows handle failed", "error", err)
	}
}
