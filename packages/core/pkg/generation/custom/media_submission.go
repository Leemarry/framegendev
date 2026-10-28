package custom

import (
	"context"
	"encoding/base64"
	"fmt"
	"strconv"
	"strings"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/internal/adapterutil"
)

const defaultMediaTaskPrefix = "~provider-default~"

func (p *AsyncMediaProvider) normalized() *AsyncMediaProvider {
	clone := *p
	clone.Model = p.Definition.NormalizeModel(p.Model)
	return &clone
}

func (p *AsyncMediaProvider) defaultView() *AsyncMediaProvider {
	clone := *p
	clone.Definition.ProtocolGroups = nil
	wire := p.Model.wire()
	clone.Model.Wire = &Wire{PollPath: p.Model.PollPath, ContentPath: p.Model.ContentPath, TaskIDPaths: wire.TaskIDPaths, StatusKeys: wire.StatusKeys, StatusValues: wire.StatusValues, ResultPaths: wire.ResultPaths, Base64Paths: wire.Base64Paths, MIMEPaths: wire.MIMEPaths}
	clone.Model.RequestOverride = nil
	clone.Model.ResultOverride = nil
	clone.Model.SubmitPath = ""
	return &clone
}

// Generate submits one request using the configured wire or protocol defaults.
// It never retries a paid submission with a different shape.
func (p *AsyncMediaProvider) Generate(ctx context.Context, request generation.Request) (generation.Response, error) {
	provider := p.normalized()
	if provider.Model.Protocol == ScriptedHTTP {
		return provider.scriptedSubmit(ctx, request)
	}
	return provider.submit(ctx, request)
}

func decodeMediaTaskID(id string) (string, bool, error) {
	if !strings.HasPrefix(id, defaultMediaTaskPrefix) {
		return id, false, nil
	}
	data, err := base64.RawURLEncoding.DecodeString(strings.TrimPrefix(id, defaultMediaTaskPrefix))
	if err != nil || len(data) == 0 {
		return "", false, fmt.Errorf("任务 ID 无效")
	}
	return string(data), true, nil
}

func (p *AsyncMediaProvider) taskID(payload map[string]any) string {
	for _, path := range p.Model.wire().TaskIDPaths {
		if id := digPath(payload, path); id != "" {
			return id
		}
	}
	return adapterutil.FirstNonEmpty(lookupStrings(payload, taskIDKeys)...)
}

func pathValue(value any, path string) any {
	current := value
	for _, segment := range strings.Split(path, ".") {
		switch node := current.(type) {
		case map[string]any:
			current = node[segment]
		case []any:
			index, err := strconv.Atoi(segment)
			if err != nil || index < 0 || index >= len(node) {
				return nil
			}
			current = node[index]
		default:
			return nil
		}
	}
	return current
}
