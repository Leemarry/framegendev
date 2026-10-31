//go:build !windows

package acp

import (
	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/childprocess"
	"os/exec"
)

func startACPProcess(cmd *exec.Cmd) (func() error, error) { return childprocess.Start(cmd) }
