package custom

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"runtime/debug"
	"time"

	"github.com/dop251/goja"
)

const (
	scriptInputLimit  = 32 << 20
	scriptOutputLimit = 4 << 20
	scriptHookTimeout = 1500 * time.Millisecond
)

type scriptWorkerInput struct {
	Version int    `json:"version"`
	Source  string `json:"source"`
	Hook    string `json:"hook"`
	Input   any    `json:"input,omitempty"`
}

func validScriptHook(name string) bool {
	switch name {
	case "submit", "parseSubmit", "poll", "parsePoll", "download", "parseDownload":
		return true
	}
	return false
}

// RunScriptWorker executes one pure JavaScript hook in a dedicated process.
// Nothing from the host is registered in the VM: no filesystem, network,
// environment, process, credential, timer, or native module bridge exists.
func RunScriptWorker(input io.Reader, output io.Writer) error {
	debug.SetMemoryLimit(96 << 20)
	raw, err := io.ReadAll(io.LimitReader(input, scriptInputLimit+1))
	if err != nil || len(raw) > scriptInputLimit {
		return errors.New("脚本输入超过限制")
	}
	var job scriptWorkerInput
	if err := json.Unmarshal(raw, &job); err != nil || !validScriptHook(job.Hook) {
		return errors.New("脚本输入无效")
	}
	if err := validateScript(&ScriptConfig{Version: job.Version, Source: job.Source}); err != nil {
		return err
	}
	vm := goja.New()
	vm.SetMaxCallStackSize(256)
	if _, err := vm.RunString(job.Source); err != nil {
		return errors.New("脚本编译失败")
	}
	call, ok := goja.AssertFunction(vm.Get(job.Hook))
	if !ok {
		return fmt.Errorf("脚本缺少 %s 钩子", job.Hook)
	}
	value, err := call(goja.Undefined(), vm.ToValue(job.Input))
	if err != nil {
		return errors.New("脚本钩子执行失败")
	}
	result, err := json.Marshal(value.Export())
	if err != nil || len(result) > scriptOutputLimit {
		return errors.New("脚本输出无效或超过限制")
	}
	var object map[string]any
	if json.Unmarshal(result, &object) != nil || object == nil {
		return errors.New("脚本必须返回对象")
	}
	_, err = output.Write(result)
	return err
}

func runScriptHook(ctx context.Context, script ScriptConfig, hook string, input any) (map[string]any, error) {
	executable, err := os.Executable()
	if err != nil {
		return nil, errors.New("脚本运行进程不可用")
	}
	return runScriptHookWithCommand(ctx, []string{executable, "--provider-script-worker"}, script, hook, input)
}

func runScriptHookWithCommand(ctx context.Context, command []string, script ScriptConfig, hook string, input any) (map[string]any, error) {
	if len(command) == 0 || !validScriptHook(hook) {
		return nil, errors.New("脚本运行参数无效")
	}
	if err := validateScript(&script); err != nil {
		return nil, err
	}
	data, err := json.Marshal(scriptWorkerInput{Version: script.Version, Source: script.Source, Hook: hook, Input: input})
	if err != nil || len(data) > scriptInputLimit {
		return nil, errors.New("脚本输入超过限制")
	}
	childCtx, cancel := context.WithTimeout(ctx, scriptHookTimeout)
	defer cancel()
	cmd := exec.CommandContext(childCtx, command[0], command[1:]...)
	cmd.Env = []string{"GOMEMLIMIT=96MiB", "GOGC=30", "GOMAXPROCS=1"}
	cmd.Stdin = bytes.NewReader(data)
	var stdout bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = io.Discard
	if err := cmd.Run(); err != nil {
		if childCtx.Err() != nil {
			return nil, errors.New("脚本运行超时")
		}
		return nil, fmt.Errorf("%s 脚本执行失败", hook)
	}
	if stdout.Len() > scriptOutputLimit {
		return nil, errors.New("脚本输出超过限制")
	}
	var result map[string]any
	if json.Unmarshal(stdout.Bytes(), &result) != nil || result == nil {
		return nil, errors.New("脚本输出不是有效对象")
	}
	return result, nil
}
