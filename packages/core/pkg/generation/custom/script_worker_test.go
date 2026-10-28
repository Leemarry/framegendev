package custom

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestScriptWorkerChild(_ *testing.T) {
	if !slices.Contains(os.Args, "-test.run=^TestScriptWorkerChild$") {
		return
	}
	if err := RunScriptWorker(os.Stdin, os.Stdout); err != nil {
		os.Exit(2)
	}
	os.Exit(0)
}

func scriptTestCommand() []string {
	return []string{os.Args[0], "-test.run=^TestScriptWorkerChild$"}
}

func TestScriptWorkerIsolatedHooksAndTimeout(t *testing.T) {
	output, err := runScriptHookWithCommand(context.Background(), scriptTestCommand(), ScriptConfig{Version: 1, Source: "function submit(input) { return {method:'POST', path:'/jobs', body:{prompt:input.prompt}} }"}, "submit", map[string]any{"prompt": "hello"})
	if err != nil || output["path"] != "/jobs" {
		t.Fatalf("output=%v err=%v", output, err)
	}
	for _, source := range []string{
		"function submit() { return {path: require('fs').readFileSync('secret')} }",
		"function submit() { return {path: require('child_process').execSync('echo unsafe')} }",
		"function submit() { return {path: process.env.SECRET} }",
		"function submit() { return {path: fetch('https://outside.example')} }",
	} {
		if _, err := runScriptHookWithCommand(context.Background(), scriptTestCommand(), ScriptConfig{Version: 1, Source: source}, "submit", nil); err == nil {
			t.Fatalf("host capability exposed: %s", source)
		}
	}
	start := time.Now()
	_, err = runScriptHookWithCommand(context.Background(), scriptTestCommand(), ScriptConfig{Version: 1, Source: "function submit() { while(true) {} }"}, "submit", nil)
	if err == nil || time.Since(start) > 5*time.Second {
		t.Fatalf("loop not bounded: elapsed=%s err=%v", time.Since(start), err)
	}
}

func TestScriptWorkerDoesNotExposeCredentialOrOversizedOutput(t *testing.T) {
	t.Setenv("SCRIPT_TEST_SECRET", "secret-value")
	if _, err := runScriptHookWithCommand(context.Background(), scriptTestCommand(), ScriptConfig{Version: 1, Source: "function submit() { return {value: typeof process} }"}, "submit", nil); err != nil {
		t.Fatal(err)
	}
	_, err := runScriptHookWithCommand(context.Background(), scriptTestCommand(), ScriptConfig{Version: 1, Source: "function submit() { return {value: 'x'.repeat(5000000)} }"}, "submit", nil)
	if err == nil || strings.Contains(err.Error(), "secret-value") {
		t.Fatalf("oversized output accepted or leaked secret: %v", err)
	}
	request, _ := json.Marshal(scriptWorkerInput{Version: 1, Source: "function submit() { return {value: typeof process} }", Hook: "submit"})
	var result bytes.Buffer
	if err := RunScriptWorker(bytes.NewReader(request), &result); err != nil || !strings.Contains(result.String(), `"undefined"`) {
		t.Fatalf("direct worker output=%q err=%v", result.String(), err)
	}
}
