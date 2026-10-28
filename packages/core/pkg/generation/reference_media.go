package generation

import (
	"encoding/base64"
	"fmt"
	"strings"
)

// NormalizeReferences combines additive typed inputs with the legacy image list,
// deduplicating the same URL when the caller sends both for compatibility.
func NormalizeReferences(request Request) ([]ReferenceMedia, error) {
	result := append([]ReferenceMedia(nil), request.ReferenceMedia...)
	seen := map[string]bool{}
	for _, ref := range result {
		if ref.URL != "" {
			seen[strings.TrimSpace(ref.URL)] = true
		}
	}
	for _, url := range request.ReferenceURLs {
		url = strings.TrimSpace(url)
		if url != "" && !seen[url] {
			result = append(result, ReferenceMedia{Kind: KindImage, Role: ReferenceRoleReference, URL: url})
			seen[url] = true
		}
	}
	for i := range result {
		ref := &result[i]
		if ref.Kind == "" {
			ref.Kind = KindImage
		}
		if ref.Role == "" {
			ref.Role = ReferenceRoleReference
		}
		if ref.Kind != KindImage && ref.Kind != KindVideo && ref.Kind != KindAudio {
			return nil, fmt.Errorf("参考素材类型无效")
		}
		if ref.Role != ReferenceRoleReference && ref.Role != ReferenceRoleFirstFrame && ref.Role != ReferenceRoleLastFrame {
			return nil, fmt.Errorf("参考素材角色无效")
		}
		if ref.Role != ReferenceRoleReference && ref.Kind != KindImage {
			return nil, fmt.Errorf("首尾帧必须是图片")
		}
		ref.URL = strings.TrimSpace(ref.URL)
		if ref.URL == "" && ref.Base64 != "" {
			data, err := base64.StdEncoding.DecodeString(ref.Base64)
			if err != nil || len(data) == 0 || !strings.HasPrefix(ref.MIMEType, string(ref.Kind)+"/") {
				return nil, fmt.Errorf("参考素材 Base64 或 MIME 无效")
			}
			ref.URL = "data:" + ref.MIMEType + ";base64," + ref.Base64
		}
		if ref.URL == "" {
			return nil, fmt.Errorf("参考素材缺少 URL 或 Base64")
		}
	}
	return result, nil
}
