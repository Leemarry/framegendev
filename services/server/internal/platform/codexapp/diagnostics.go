package codexapp

import (
	"regexp"
	"strings"
	"sync"
)

var secretPattern = regexp.MustCompile("(?i)(bearer[ ]+|(?:authorization|api[ _-]?key|access_token|refresh_token|experimental_bearer_token|token|password)[\"']?[ ]*[:=][ ]*[\"']?(?:bearer[ ]+)?)[^\\s\"',}]+|sk-[A-Za-z0-9_-]+")
var urlPattern = regexp.MustCompile("(?i)https?://[^\\s\"'<>]+")

type diagnosticBuffer struct {
	mu   sync.Mutex
	data string
}

func (b *diagnosticBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.data += string(p)
	if len(b.data) > 8192 {
		b.data = b.data[len(b.data)-8192:]
	}
	return len(p), nil
}
func (b *diagnosticBuffer) message() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return SafeMessage(strings.TrimSpace(b.data))
}
