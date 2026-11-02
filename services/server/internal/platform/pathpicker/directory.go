// Package pathpicker opens a native directory chooser on the local application host.
package pathpicker

import (
	"bytes"
	"context"
	"fmt"
	"os/exec"
	"runtime"
	"strings"

	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/childprocess"
)

// Directory returns the user-selected directory, or an empty string on cancellation.
// All scripts are constant; no path or request text is interpolated into a shell.
func Directory(ctx context.Context) (string, error) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		script := `Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = '选择 Agent 安装目录'
$dialog.ShowNewFolderButton = $false
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
try { if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Write($dialog.SelectedPath) } } finally { $dialog.Dispose(); $owner.Dispose() }`
		cmd = exec.CommandContext(ctx, "powershell.exe", "-NoProfile", "-STA", "-NonInteractive", "-Command", script)
	case "darwin":
		cmd = exec.CommandContext(ctx, "osascript", "-e", `try
POSIX path of (choose folder with prompt "选择 Agent 安装目录")
on error number -128
return ""
end try`)
	default:
		cmd = exec.CommandContext(ctx, "zenity", "--file-selection", "--directory", "--title=选择 Agent 安装目录")
	}
	var out bytes.Buffer
	cmd.Stdout = &out
	closeTree, err := childprocess.Start(cmd)
	if err != nil {
		return "", fmt.Errorf("打开目录选择窗口: %w", err)
	}
	defer func() { _ = closeTree() }()
	if err := cmd.Wait(); err != nil {
		if runtime.GOOS == "linux" && cmd.ProcessState.ExitCode() == 1 {
			return "", nil
		}
		return "", fmt.Errorf("目录选择窗口未完成: %w", err)
	}
	return strings.TrimSpace(out.String()), nil
}
