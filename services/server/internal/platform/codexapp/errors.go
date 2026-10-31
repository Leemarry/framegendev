package codexapp

import (
	"errors"
	"fmt"
	"strings"
)

// RuntimeError identifies a native failure without exposing credentials.
type RuntimeError struct {
	Stage string
	Cause error
}

func (e *RuntimeError) Error() string {
	label := map[string]string{"resolve": "找不到 Codex 程序", "start": "Codex 程序启动失败", "initialize": "Codex 协议连接失败", "configuration": "Codex 配置错误", "authentication": "Codex 认证失败", "model": "Codex 模型调用失败"}[e.Stage]
	if label == "" {
		label = "Codex 运行失败"
	}
	return fmt.Sprintf("%s：%s", label, SafeMessage(e.Cause.Error()))
}

// Unwrap preserves cancellation and operating system error checks.
func (e *RuntimeError) Unwrap() error { return e.Cause }

// Failure assigns an operation stage while retaining more specific native failures.
func Failure(stage string, err error) error {
	if err == nil {
		return nil
	}
	var native *RuntimeError
	if errors.As(err, &native) {
		return err
	}
	message := strings.ToLower(err.Error())
	for _, clue := range []string{"unauthorized", "authentication", "invalid api key", "invalid_api_key", "401", "not logged in", "token expired"} {
		if strings.Contains(message, clue) {
			stage = "authentication"
			break
		}
	}
	if strings.Contains(message, "config.toml") || strings.Contains(message, "toml parse") {
		stage = "configuration"
	}
	return &RuntimeError{Stage: stage, Cause: err}
}
