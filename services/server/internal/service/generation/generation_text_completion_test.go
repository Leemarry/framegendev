package generation

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"testing"

	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/multimodal"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/textcompletion"
)

func TestImageAttemptSeparatesSystemAndUserInputs(t *testing.T) {
	messages := imageAttemptMessages("assistant rules", "analyze these images", []string{"data:image/png;base64,YWJj"})
	if len(messages) != 2 || messages[0].Role != multimodal.RoleSystem || messages[0].Parts[0].Text != "assistant rules" || messages[1].Role != multimodal.RoleUser || len(messages[1].Parts) != 2 || messages[1].Parts[1].URI != "data:image/png;base64,YWJj" {
		t.Fatalf("messages = %+v", messages)
	}
}

func TestCompleteTextPassesImagesAndInstructionToSelectedLocalAgent(t *testing.T) {
	workflow := NewGenerationService(nil, nil, nil)
	var got textcompletion.Request
	backend := textcompletion.BackendFunc(func(_ context.Context, request textcompletion.Request) (textcompletion.Result, error) {
		got = request
		return textcompletion.Result{Text: "style"}, nil
	})
	service := textcompletion.NewService(nil, nil, nil, nil)
	service.Register(textcompletion.ExecutorCodeBuddy, "CodeBuddy", backend, nil, nil)
	workflow.SetTextCompletionService(service)
	result, err := workflow.CompleteText(context.Background(), TextCompletionRequest{
		Prompt: "analyze", SystemInstruction: "style assistant", RouteID: "local-agent/codebuddy/model-a", ReferenceURLs: []string{"data:image/png;base64,YWJj"},
	})
	if err != nil || result != "style" || got.Model != "model-a" || got.SystemInstruction != "style assistant" || len(got.ReferenceURLs) != 1 || got.ReferenceURLs[0] != "data:image/png;base64,YWJj" {
		t.Fatalf("result=%q request=%+v err=%v", result, got, err)
	}
}

func TestResolveTextCompletionReferencesInlinesLocalMediaAssets(t *testing.T) {
	assets := newTestMediaAssets(t, filepath.Join(t.TempDir(), "settings.db"), t.TempDir())
	asset := savePNGReferenceAsset(t, assets, 24, 24)
	workflow := NewGenerationService(nil, nil, assets)

	references, err := workflow.resolveTextCompletionReferences([]string{
		asset.URL,
		"https://cdn.example.com/style.jpg",
		"   ",
	})
	if err != nil {
		t.Fatalf("resolve: %v", err)
	}
	if len(references) != 2 {
		t.Fatalf("references = %#v, want 2 entries", references)
	}
	// 本机素材必须变成模型能读的 data URI，否则外部模型拿到的是相对地址。
	if !strings.HasPrefix(references[0], "data:image/png;base64,") {
		t.Fatalf("local asset reference = %q, want data URI", references[0])
	}
	// 远程地址原样透传，不再下载一遍。
	if references[1] != "https://cdn.example.com/style.jpg" {
		t.Fatalf("remote reference = %q, want passthrough", references[1])
	}
}

func TestResolveTextCompletionReferencesRejectsUnknownAssetID(t *testing.T) {
	assets := newTestMediaAssets(t, filepath.Join(t.TempDir(), "settings.db"), t.TempDir())
	workflow := NewGenerationService(nil, nil, assets)

	_, err := workflow.resolveTextCompletionReferences([]string{"/api/v1/media-assets/missing/content"})
	if err == nil || !strings.Contains(err.Error(), "was not found") {
		t.Fatalf("err = %v, want missing asset error", err)
	}
}

func TestResolveTextCompletionReferencesWithoutAssetStore(t *testing.T) {
	workflow := NewGenerationService(nil, nil, nil)

	references, err := workflow.resolveTextCompletionReferences([]string{"data:image/png;base64,AAAA"})
	if err != nil {
		t.Fatalf("resolve: %v", err)
	}
	if len(references) != 1 || references[0] != "data:image/png;base64,AAAA" {
		t.Fatalf("references = %#v, want the data URI untouched", references)
	}
}

func TestResolveTextCompletionReferencesEmptyInput(t *testing.T) {
	workflow := NewGenerationService(nil, nil, nil)

	references, err := workflow.resolveTextCompletionReferences(nil)
	if err != nil {
		t.Fatalf("resolve: %v", err)
	}
	if references != nil {
		t.Fatalf("references = %#v, want nil", references)
	}
}

// 带参考图时必须拒绝读不了图的路由，而且要报成「模型不支持读图」，
// 不能退化成通用的调用失败——那样用户只会以为是自己 key 没配好。
func TestResolveTextRouteForRequestRejectsRouteWithoutVision(t *testing.T) {
	workflow := NewGenerationService(nil, nil, nil)

	_, err := workflow.resolveTextRouteForRequest(coregeneration.RouteOfficialDeepSeekV4ProText, true)
	if !errors.Is(err, ErrTextRouteCannotReadImages) {
		t.Fatalf("err = %v, want ErrTextRouteCannotReadImages", err)
	}
}

// 能读图的路由才往后走配置校验；settings 为空时应当报「没配置」，
// 而不是报「不支持读图」。
func TestResolveTextRouteForRequestAcceptsVisionRouteBeforeConfigCheck(t *testing.T) {
	workflow := NewGenerationService(nil, nil, nil)

	_, err := workflow.resolveTextRouteForRequest(coregeneration.RouteOfficialGPT55Text, true)
	if err == nil {
		t.Fatal("expected the unconfigured route to be rejected")
	}
	if errors.Is(err, ErrTextRouteCannotReadImages) {
		t.Fatalf("err = %v, a vision route must not be rejected for lacking vision", err)
	}
}
