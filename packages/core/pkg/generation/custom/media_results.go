package custom

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"strings"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

func decodeMediaPayload(reader io.Reader) (map[string]any, error) {
	data, err := io.ReadAll(io.LimitReader(reader, 64<<20+1))
	if err != nil || len(data) > 64<<20 {
		return nil, fmt.Errorf("媒体 JSON 为空、过大或读取失败")
	}
	// 任务 ID 可能是超过 2^53 的整数；默认 json.Unmarshal 会把它变成 float64
	// 并悄悄改掉末位，轮询时就查不到这个任务了。
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.UseNumber()
	var value any
	if err := decoder.Decode(&value); err != nil {
		return nil, err
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		return nil, fmt.Errorf("媒体接口返回了多余内容")
	}
	switch payload := value.(type) {
	case map[string]any:
		return payload, nil
	case []any:
		return map[string]any{"status": "completed", "result": payload}, nil
	default:
		return nil, fmt.Errorf("媒体接口需要 JSON 对象或结果数组")
	}
}

func (p *AsyncMediaProvider) decodeAssets(payload any) ([]generation.Asset, error) {
	assets := []generation.Asset{}
	seen := map[string]int{}
	add := func(asset generation.Asset) {
		key := asset.URL + "|" + asset.Base64
		if index, exists := seen[key]; !exists {
			assets = append(assets, asset)
			seen[key] = len(assets) - 1
		} else if assets[index].MIMEType == p.mimeType("") && asset.MIMEType != p.mimeType("") {
			assets[index].MIMEType = asset.MIMEType
		}
	}
	wire := p.Model.wire()
	var walk func(any, string, int) error
	walk = func(value any, inheritedMIME string, depth int) error {
		if depth > 12 {
			return fmt.Errorf("媒体结果嵌套过深")
		}
		switch node := value.(type) {
		case []any:
			for _, item := range node {
				if err := walk(item, inheritedMIME, depth+1); err != nil {
					return err
				}
			}
		case string:
			asset, ok, err := p.decodeAssetValue(node, inheritedMIME, false)
			if err != nil {
				return err
			}
			if ok {
				add(asset)
			}
		case map[string]any:
			mimeType := inheritedMIME
			paths := append(append([]string{}, wire.MIMEPaths...), "mime_type", "mimeType", "content_type")
			for _, path := range paths {
				if v := digPath(node, path); v != "" {
					mimeType = v
					break
				}
			}
			resultPaths := append(append([]string{}, wire.ResultPaths...), assetURLPaths...)
			for _, path := range resultPaths {
				for _, candidate := range valuesAtPath(node, path) {
					if text, ok := candidate.(string); ok {
						asset, valid, err := p.decodeAssetValue(text, mimeType, false)
						if err != nil {
							return err
						}
						if valid {
							add(asset)
						}
					}
				}
			}
			base64Paths := append(append([]string{}, wire.Base64Paths...), "b64_json", "base64")
			for _, path := range base64Paths {
				for _, candidate := range valuesAtPath(node, path) {
					if text, ok := candidate.(string); ok && text != "" {
						asset, _, err := p.decodeAssetValue(text, mimeType, true)
						if err != nil {
							return err
						}
						add(asset)
					}
				}
			}
			for _, key := range []string{"data", "result", "output", "outputs", "videos", "audios", "assets", "results", "task", "metadata"} {
				if child, ok := node[key]; ok {
					if err := walk(child, mimeType, depth+1); err != nil {
						return err
					}
				}
			}
		}
		return nil
	}
	if err := walk(payload, "", 0); err != nil {
		return nil, err
	}
	return assets, nil
}

func (p *AsyncMediaProvider) decodeAssetValue(value, mimeType string, isBase64 bool) (generation.Asset, bool, error) {
	value = strings.TrimSpace(value)
	asset := generation.Asset{Kind: p.Model.Kind}
	if strings.HasPrefix(value, "http://") || strings.HasPrefix(value, "https://") {
		if err := validateAssetURL(value); err != nil {
			return asset, false, err
		}
		asset.URL = value
	} else {
		if strings.HasPrefix(value, "data:") {
			metadata, encoded, ok := strings.Cut(strings.TrimPrefix(value, "data:"), ",")
			if !ok || !strings.HasSuffix(metadata, ";base64") {
				return asset, false, fmt.Errorf("媒体 data URL 无效")
			}
			mimeType = strings.TrimSuffix(metadata, ";base64")
			value = encoded
			isBase64 = true
		}
		if !isBase64 {
			return asset, false, nil
		}
		decoded, err := base64.StdEncoding.DecodeString(value)
		if err != nil || len(decoded) == 0 {
			return asset, false, fmt.Errorf("媒体 Base64 内容无效")
		}
		asset.Base64 = value
	}
	if mimeType == "" {
		mimeType = p.mimeType("")
	}
	mediaType, _, err := mime.ParseMediaType(mimeType)
	if err != nil || !strings.HasPrefix(mediaType, string(p.Model.Kind)+"/") {
		return asset, false, fmt.Errorf("媒体 MIME 类型与模型产物不匹配")
	}
	asset.MIMEType = mediaType
	return asset, true, nil
}

func valuesAtPath(value any, path string) []any {
	parts := strings.SplitN(path, ".", 2)
	if array, ok := value.([]any); ok {
		if parts[0] == "*" {
			var values []any
			for _, item := range array {
				if len(parts) == 1 {
					values = append(values, item)
				} else {
					values = append(values, valuesAtPath(item, parts[1])...)
				}
			}
			return values
		}
	}
	current := pathValue(value, parts[0])
	if current == nil {
		return nil
	}
	if len(parts) == 1 {
		return []any{current}
	}
	return valuesAtPath(current, parts[1])
}
