package custom

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/internal/adapterutil"
)

type scriptRequest struct {
	Method string         `json:"method"`
	Path   string         `json:"path"`
	Body   map[string]any `json:"body,omitempty"`
}

type scriptResult struct {
	TaskID string             `json:"taskId,omitempty"`
	Status string             `json:"status"`
	Text   string             `json:"text,omitempty"`
	Error  string             `json:"error,omitempty"`
	Assets []generation.Asset `json:"assets,omitempty"`
}

func (p *AsyncMediaProvider) scriptHook(ctx context.Context, hook string, input any) (map[string]any, error) {
	if p.Model.Script == nil {
		return nil, fmt.Errorf("模型未配置脚本")
	}
	if len(p.scriptCommand) > 0 {
		return runScriptHookWithCommand(ctx, p.scriptCommand, *p.Model.Script, hook, input)
	}
	return runScriptHook(ctx, *p.Model.Script, hook, input)
}

func decodeScriptObject[T any](value map[string]any, output *T) error {
	encoded, err := json.Marshal(value)
	if err != nil {
		return fmt.Errorf("脚本输出无效")
	}
	decoder := json.NewDecoder(bytes.NewReader(encoded))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(output); err != nil {
		return fmt.Errorf("脚本输出不符合协议 Schema")
	}
	return nil
}

func (p *AsyncMediaProvider) scriptHTTP(ctx context.Context, description map[string]any) (map[string]any, error) {
	var request scriptRequest
	if err := decodeScriptObject(description, &request); err != nil {
		return nil, err
	}
	if err := validateEndpoint(request.Path); err != nil || request.Path == "" {
		return nil, fmt.Errorf("脚本请求路径必须是同源相对路径")
	}
	method := strings.ToUpper(request.Method)
	if method != http.MethodGet && method != http.MethodPost {
		return nil, fmt.Errorf("脚本请求只允许 GET 或 POST")
	}
	if method == http.MethodGet && request.Body != nil || method == http.MethodPost && request.Body == nil {
		return nil, fmt.Errorf("脚本请求方法与请求体不匹配")
	}
	var body io.Reader
	contentType := ""
	if method == http.MethodPost {
		encoded, err := json.Marshal(request.Body)
		if err != nil || len(encoded) > scriptInputLimit {
			return nil, fmt.Errorf("脚本请求体无效或过大")
		}
		body, contentType = bytes.NewReader(encoded), "application/json"
	}
	resp, err := Request(ctx, p.Client, p.Definition.BaseURL, request.Path, ScriptedHTTP, p.APIKey, contentType, body, p.Definition.Auth)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	content, err := io.ReadAll(io.LimitReader(resp.Body, mediaContentLimit+1))
	if err != nil || len(content) > mediaContentLimit {
		return nil, fmt.Errorf("脚本上游响应过大或无法读取")
	}
	contentType = SafeError(strings.TrimSpace(strings.Split(resp.Header.Get("Content-Type"), ";")[0]), p.APIKey)
	output := map[string]any{"statusCode": resp.StatusCode, "contentType": contentType}
	if json.Valid(content) {
		decoder := json.NewDecoder(bytes.NewReader(content))
		decoder.UseNumber()
		var value any
		if err := decoder.Decode(&value); err != nil {
			return nil, fmt.Errorf("脚本上游 JSON 无效")
		}
		output["body"] = SanitizeMetadata(value, p.APIKey)
	} else {
		if len(content) > scriptInputLimit/2 {
			return nil, fmt.Errorf("脚本下载内容超过处理上限")
		}
		if p.APIKey != "" {
			content = bytes.ReplaceAll(content, []byte(p.APIKey), []byte("[redacted]"))
		}
		output["base64"] = base64.StdEncoding.EncodeToString(content)
	}
	return output, nil
}

func (p *AsyncMediaProvider) scriptParse(ctx context.Context, hook string, response map[string]any) (scriptResult, error) {
	output, err := p.scriptHook(ctx, hook, response)
	if err != nil {
		return scriptResult{}, err
	}
	var result scriptResult
	if err := decodeScriptObject(output, &result); err != nil {
		return scriptResult{}, err
	}
	switch result.Status {
	case "submitted", "running", "completed", "failed":
	default:
		return scriptResult{}, fmt.Errorf("脚本返回未知任务状态")
	}
	if result.Status == "failed" {
		return result, fmt.Errorf("上游生成失败: %s", SafeError(result.Error, p.APIKey))
	}
	if result.Status != "completed" && result.TaskID == "" {
		return scriptResult{}, fmt.Errorf("脚本未返回任务 ID")
	}
	if result.Status == "completed" && p.Model.Kind == generation.KindText && strings.TrimSpace(result.Text) == "" {
		return scriptResult{}, fmt.Errorf("文本脚本未返回内容")
	}
	for _, asset := range result.Assets {
		if asset.Kind != p.Model.Kind || asset.URL == "" && asset.Base64 == "" {
			return scriptResult{}, fmt.Errorf("脚本产物类型或内容无效")
		}
		if asset.URL != "" {
			origin, originErr := url.Parse(p.Definition.BaseURL)
			target, targetErr := url.Parse(asset.URL)
			if originErr != nil || targetErr != nil || target.User != nil ||
				target.Scheme != origin.Scheme || !strings.EqualFold(target.Host, origin.Host) {
				return scriptResult{}, fmt.Errorf("脚本产物地址必须与供应商同源")
			}
		}
		if asset.Base64 != "" {
			if _, err := base64.StdEncoding.DecodeString(asset.Base64); err != nil || !strings.HasPrefix(asset.MIMEType, string(asset.Kind)+"/") {
				return scriptResult{}, fmt.Errorf("脚本产物 Base64 或 MIME 无效")
			}
		}
	}
	return result, nil
}

func (p *AsyncMediaProvider) scriptedSubmit(ctx context.Context, request generation.Request) (generation.Response, error) {
	if strings.TrimSpace(request.Prompt) == "" {
		return generation.Response{}, generation.ErrMissingPrompt
	}
	if request.Model != "" && request.Model != p.Model.ID {
		return generation.Response{}, fmt.Errorf("请求模型与配置不一致")
	}
	prepared, err := prepareModelRequest(p.Definition, p.Model, request)
	if err != nil {
		return generation.Response{}, err
	}
	references, err := generation.NormalizeReferences(prepared)
	if err != nil {
		return generation.Response{}, err
	}
	description, err := p.scriptHook(ctx, "submit", map[string]any{"model": p.Model.ID, "prompt": prepared.Prompt, "params": prepared.Params, "references": references})
	if err != nil {
		return generation.Response{}, err
	}
	response, err := p.scriptHTTP(ctx, description)
	if err != nil {
		return generation.Response{}, err
	}
	result, err := p.scriptParse(ctx, "parseSubmit", response)
	if err != nil {
		return generation.Response{}, err
	}
	return generation.Response{ID: adapterutil.JoinTaskID(taskPrefix(request), result.TaskID), Model: p.Model.ID, Status: result.Status, Text: result.Text, Assets: result.Assets}, nil
}

func (p *AsyncMediaProvider) scriptedGet(ctx context.Context, id string) (generation.Response, error) {
	prefix, taskID := adapterutil.SplitTaskID(strings.TrimSpace(id))
	if taskID == "" {
		return generation.Response{}, fmt.Errorf("任务 ID 无效")
	}
	description, err := p.scriptHook(ctx, "poll", map[string]any{"taskId": taskID})
	if err != nil {
		return generation.Response{}, err
	}
	response, err := p.scriptHTTP(ctx, description)
	if err != nil {
		return generation.Response{}, err
	}
	result, err := p.scriptParse(ctx, "parsePoll", response)
	if err != nil {
		return generation.Response{}, err
	}
	if result.Status == "completed" && len(result.Assets) == 0 {
		description, err = p.scriptHook(ctx, "download", map[string]any{"taskId": taskID})
		if err != nil {
			return generation.Response{}, err
		}
		response, err = p.scriptHTTP(ctx, description)
		if err != nil {
			return generation.Response{}, err
		}
		result, err = p.scriptParse(ctx, "parseDownload", response)
		if err != nil {
			return generation.Response{}, err
		}
		if len(result.Assets) == 0 {
			return generation.Response{}, fmt.Errorf("下载接口未返回有效媒体")
		}
	}
	return generation.Response{ID: adapterutil.JoinTaskID(prefix, taskID), Model: p.Model.ID, Status: result.Status, Assets: result.Assets}, nil
}
