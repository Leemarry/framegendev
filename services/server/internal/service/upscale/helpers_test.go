package upscale

import (
	"os"
	"path/filepath"
	"testing"
)

// writeTempFile 写入一个临时源文件并返回路径；测试只需可读内容。
func writeTempFile(t *testing.T, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "source.mp4")
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatalf("writing temp source: %v", err)
	}
	return path
}
