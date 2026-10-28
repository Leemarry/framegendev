package settings

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/custom"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/multimodal"
)

func testCustomText(ctx context.Context, definition custom.Definition, model custom.Model, key string, input CustomProviderTestRequest) (string, error) {
	parts := []multimodal.Part{{Modality: multimodal.ModalityText, Text: input.Prompt}}
	for _, reference := range input.ReferenceURLs {
		parts = append(parts, multimodal.Part{Modality: multimodal.ModalityImage, URI: reference})
	}
	for _, reference := range input.ReferenceMedia {
		part := multimodal.Part{Modality: multimodal.Modality(reference.Kind), URI: reference.URL, MIMEType: reference.MIMEType}
		if reference.Base64 != "" {
			data, err := base64.StdEncoding.DecodeString(reference.Base64)
			if err != nil {
				return "", fmt.Errorf("参考素材 Base64 无效")
			}
			part.Data = data
		}
		parts = append(parts, part)
	}
	var params struct {
		Temperature *float32 `json:"temperature"`
		MaxTokens   *int     `json:"maxTokens"`
		TopP        *float32 `json:"topP"`
		Stop        []string `json:"stop"`
	}
	raw, err := json.Marshal(input.Params)
	if err != nil {
		return "", err
	}
	if err = json.Unmarshal(raw, &params); err != nil {
		return "", fmt.Errorf("文本参数格式无效: %w", err)
	}
	output, err := (&custom.TextProvider{Definition: definition, Model: model, APIKey: key}).Generate(ctx, multimodal.GenerateRequest{Messages: []multimodal.Message{{Role: multimodal.RoleUser, Parts: parts}}, Options: multimodal.GenerateOptions{Model: model.ID, Temperature: params.Temperature, MaxTokens: params.MaxTokens, TopP: params.TopP, Stop: params.Stop}})
	if err != nil {
		return "", err
	}
	var text strings.Builder
	for _, message := range output.Messages {
		for _, part := range message.Parts {
			text.WriteString(part.Text)
		}
	}
	result := strings.TrimSpace(text.String())
	if result == "" {
		return "", fmt.Errorf("文本接口未返回生成内容")
	}
	return custom.SafeError(result, key), nil
}

type pendingCustomMediaTest struct{ taskID string }

func (pending *pendingCustomMediaTest) Error() string {
	return "任务已提交，结果尚未验证；继续查询同一任务，不会再次提交。"
}

func testCustomMedia(ctx context.Context, provider generation.Provider, definition custom.Definition, model custom.Model, key string, request generation.Request, resumeTaskID string) ([]CustomProviderTestArtifact, error) {
	result := generation.Response{ID: resumeTaskID, Status: "submitted"}
	var err error
	if resumeTaskID == "" {
		result, err = provider.Generate(ctx, request)
		if err != nil {
			return nil, err
		}
	}
	for len(result.Assets) == 0 {
		if result.Status == "failed" {
			if message, ok := result.Metadata["error"].(string); ok && message != "" {
				return nil, fmt.Errorf("生成任务失败: %s", custom.SafeError(message, key))
			}
			return nil, fmt.Errorf("生成任务失败")
		}
		if result.ID == "" || !custom.IsAsyncProtocol(model.Protocol) {
			return nil, fmt.Errorf("生成接口未返回完整结果")
		}
		pollTaskID := result.ID
		result, err = provider.Get(ctx, pollTaskID)
		if err != nil {
			if pollTaskID != "" {
				return nil, &pendingCustomMediaTest{taskID: pollTaskID}
			}
			return nil, err
		}
		if len(result.Assets) > 0 {
			break
		}
		if result.Status == "completed" {
			return nil, fmt.Errorf("任务已完成但没有生成结果")
		}
		timer := time.NewTimer(time.Second)
		select {
		case <-ctx.Done():
			timer.Stop()
			return nil, &pendingCustomMediaTest{taskID: result.ID}
		case <-timer.C:
		}
	}
	artifacts := make([]CustomProviderTestArtifact, 0, len(result.Assets))
	for _, asset := range result.Assets {
		bytes, mimeType, err := verifyCustomArtifact(ctx, definition, model, key, asset)
		if err != nil {
			if ctx.Err() != nil && result.ID != "" {
				return nil, &pendingCustomMediaTest{taskID: result.ID}
			}
			return nil, err
		}
		artifacts = append(artifacts, CustomProviderTestArtifact{Kind: string(asset.Kind), MIMEType: mimeType, Bytes: bytes})
	}
	return artifacts, nil
}

func verifyCustomArtifact(ctx context.Context, definition custom.Definition, model custom.Model, key string, asset generation.Asset) (int64, string, error) {
	const limit = 512 << 20
	if asset.Kind != "" && asset.Kind != model.Kind {
		return 0, "", fmt.Errorf("生成结果类型与模型输出不一致")
	}
	if asset.Base64 != "" {
		raw, err := base64.StdEncoding.DecodeString(asset.Base64)
		if err != nil || len(raw) == 0 {
			return 0, "", fmt.Errorf("生成结果 Base64 无效或为空")
		}
		if len(raw) > limit {
			return 0, "", fmt.Errorf("生成结果过大")
		}
		mimeType, err := customArtifactMIME(model.Kind, asset.MIMEType, raw)
		if err != nil {
			return 0, "", err
		}
		return int64(len(raw)), mimeType, nil
	}
	target, err := url.Parse(asset.URL)
	if err != nil || target.Hostname() == "" || (target.Scheme != "https" && target.Scheme != "http") || target.User != nil {
		return 0, "", fmt.Errorf("生成结果地址无效")
	}
	root, _ := url.Parse(definition.BaseURL)
	credential := ""
	auth := &custom.AuthConfig{Type: "none"}
	if target.Scheme == root.Scheme && target.Host == root.Host {
		credential = key
		auth = definition.Auth
	}
	response, err := custom.Request(ctx, nil, target.Scheme+"://"+target.Host, target.RequestURI(), model.Protocol, credential, "", nil, auth)
	if err != nil {
		if ctx.Err() != nil {
			return 0, "", ctx.Err()
		}
		return 0, "", fmt.Errorf("无法下载生成结果")
	}
	defer response.Body.Close()
	sample := make([]byte, 512)
	count, readErr := io.ReadFull(response.Body, sample)
	if readErr != nil && readErr != io.EOF && readErr != io.ErrUnexpectedEOF {
		return 0, "", fmt.Errorf("读取生成结果失败: %w", readErr)
	}
	declared := response.Header.Get("Content-Type")
	if declared == "" || declared == "application/octet-stream" {
		declared = asset.MIMEType
	}
	mimeType, err := customArtifactMIME(model.Kind, declared, sample[:count])
	if err != nil {
		return 0, "", err
	}
	size, err := io.Copy(io.Discard, io.LimitReader(response.Body, limit+1-int64(count)))
	size += int64(count)
	if err != nil {
		return 0, "", fmt.Errorf("生成结果下载未完成: %w", err)
	}
	if size == 0 || size > limit {
		return 0, "", fmt.Errorf("生成结果内容为空或过大")
	}
	return size, mimeType, nil
}

func customArtifactMIME(kind generation.Kind, declared string, sample []byte) (string, error) {
	if len(sample) == 0 {
		return "", fmt.Errorf("生成结果内容为空")
	}
	declared = strings.ToLower(strings.TrimSpace(strings.Split(declared, ";")[0]))
	prefix := string(kind) + "/"
	if declared != "" && declared != "application/octet-stream" && !strings.HasPrefix(declared, prefix) {
		return "", fmt.Errorf("生成结果 MIME 类型与模型输出不一致")
	}
	detected := http.DetectContentType(sample)
	if detected == "application/octet-stream" {
		if strings.HasPrefix(declared, prefix) {
			return declared, nil
		}
		return "", fmt.Errorf("无法验证生成结果媒体格式")
	}
	if kind == generation.KindAudio && (detected == "video/mp4" && declared == "audio/mp4" || detected == "application/ogg" && strings.HasPrefix(declared, "audio/")) {
		return declared, nil
	}
	if !strings.HasPrefix(detected, prefix) {
		return "", fmt.Errorf("生成结果内容不是声明的媒体类型")
	}
	return detected, nil
}
