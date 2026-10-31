package generation

import (
	"testing"

	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

func TestGenerationProjectIDFromScopeID(t *testing.T) {
	tests := []struct {
		name    string
		scopeID string
		want    string
	}{
		{name: "project scope", scopeID: "project-alpha", want: "alpha"},
		{name: "trims whitespace", scopeID: " project-alpha ", want: "alpha"},
		{name: "studio scope", scopeID: "studio", want: ""},
		{name: "empty scope", scopeID: "", want: ""},
		{name: "sanitizes project id", scopeID: "project-alpha/beta", want: "alpha-beta"},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := GenerationProjectIDFromScopeID(test.scopeID); got != test.want {
				t.Fatalf("GenerationProjectIDFromScopeID(%q) = %q, want %q", test.scopeID, got, test.want)
			}
		})
	}
}

func TestGenerationProjectIDForRequestPrefersExplicitProjectID(t *testing.T) {
	if got := GenerationProjectIDForRequest("alpha", "episode-video:episode-1:clip-1"); got != "alpha" {
		t.Fatalf("GenerationProjectIDForRequest() = %q, want alpha", got)
	}
	if got := GenerationProjectIDForRequest("", "project-beta"); got != "beta" {
		t.Fatalf("GenerationProjectIDForRequest() fallback = %q, want beta", got)
	}
}

func TestGenerationBackgroundRouting(t *testing.T) {
	tests := []struct {
		name       string
		route      coregeneration.ModelRoute
		wantRun    bool
		wantSubmit bool
	}{
		{
			name:    "synchronous image runs in server background",
			route:   coregeneration.ModelRoute{Kind: coregeneration.KindImage},
			wantRun: true,
		},
		{
			name:    "synchronous video runs in server background",
			route:   coregeneration.ModelRoute{Kind: coregeneration.KindVideo},
			wantRun: true,
		},
		{
			name:       "asynchronous video submits in server background",
			route:      coregeneration.ModelRoute{Kind: coregeneration.KindVideo, Async: true},
			wantSubmit: true,
		},
		{
			name:  "synchronous audio keeps foreground behavior",
			route: coregeneration.ModelRoute{Kind: coregeneration.KindAudio},
		},
		{
			name:       "asynchronous audio submits in server background",
			route:      coregeneration.ModelRoute{Kind: coregeneration.KindAudio, Async: true},
			wantSubmit: true,
		},
		{
			// A local ComfyUI image workflow is async too: it returns a prompt id
			// and the poller fetches the frame.
			name:       "asynchronous image submits in server background",
			route:      coregeneration.ModelRoute{Kind: coregeneration.KindImage, Async: true},
			wantSubmit: true,
		},
		{
			name:  "text keeps foreground behavior",
			route: coregeneration.ModelRoute{Kind: coregeneration.KindText},
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := ShouldRunGenerationInBackground(test.route); got != test.wantRun {
				t.Fatalf("ShouldRunGenerationInBackground() = %v, want %v", got, test.wantRun)
			}
			if got := ShouldSubmitGenerationInBackground(test.route); got != test.wantSubmit {
				t.Fatalf("ShouldSubmitGenerationInBackground() = %v, want %v", got, test.wantSubmit)
			}
		})
	}
}

func TestGenerationResponseFromCoreIncludesVideoPosterURL(t *testing.T) {
	response := GenerationResponseFromCore(coregeneration.Response{
		ID:     "generation-video-poster",
		Status: "completed",
		Assets: []coregeneration.Asset{
			{
				Kind: coregeneration.KindVideo,
				URL:  "/api/v1/media-assets/video-with-poster/content",
				Metadata: map[string]any{
					"poster_url": "/api/v1/media-assets/video-with-poster/poster",
				},
			},
		},
	}, string(coregeneration.KindVideo))

	if len(response.Assets) != 1 || response.Assets[0].PosterURL != "/api/v1/media-assets/video-with-poster/poster" {
		t.Fatalf("assets = %#v, want poster URL from metadata", response.Assets)
	}
}

func TestGenerationResponseFromCoreKeepsAssetIDFromRemoteURLFallback(t *testing.T) {
	// 本地缓存失败会退回远程 CDN 地址，此时 URL 反推不出素材 ID；
	// 必须取缓存阶段写进 metadata 的 asset_id，否则任务资产行为空、卡片停在「生成中」。
	response := GenerationResponseFromCore(coregeneration.Response{
		ID:     "generation-remote-fallback",
		Status: "completed",
		Assets: []coregeneration.Asset{
			{
				Kind: coregeneration.KindImage,
				URL:  "https://cdn.example.com/sha256/aa/bb.png.q95.jpg",
				Metadata: map[string]any{
					"asset_id": "asset-linked-remote",
				},
			},
		},
	}, string(coregeneration.KindImage))

	if len(response.Assets) != 1 {
		t.Fatalf("assets = %#v, want one asset", response.Assets)
	}
	if response.Assets[0].AssetID != "asset-linked-remote" {
		t.Fatalf("asset id = %q, want asset-linked-remote", response.Assets[0].AssetID)
	}
}

func TestGenerationResponseFromCoreFailsCompletedImageWithoutAssets(t *testing.T) {
	response := GenerationResponseFromCore(coregeneration.Response{
		ID:     "generation-empty-image",
		Status: "completed",
		Model:  "gemini-3.1-flash-image",
	}, string(coregeneration.KindImage))

	if response.Status != "failed" {
		t.Fatalf("status = %q, want failed", response.Status)
	}
	if response.Message != "图像生成失败。" {
		t.Fatalf("message = %q, want image failure", response.Message)
	}
	if response.Error != "生成请求已完成，但未返回图片素材。" {
		t.Fatalf("error = %q, want empty image asset reason", response.Error)
	}
}

func TestGenerationRequestFromMessageSelectsMediagoHappyHorseModelFromReferences(t *testing.T) {
	route, ok := coregeneration.FindRoute(coregeneration.RouteMediagoHappyHorse11)
	if !ok {
		t.Fatalf("missing route %q", coregeneration.RouteMediagoHappyHorse11)
	}
	payload := GenerationMessageRequest{
		Kind:     string(route.Kind),
		RouteID:  route.ID,
		Provider: route.Provider,
		Model:    route.Model,
		Prompt:   "animate the character",
	}

	textRequest := GenerationRequestFromMessage(payload, route, nil)
	if textRequest.Model != coregeneration.ModelHappyHorse11T2V {
		t.Fatalf("text model = %q, want %q", textRequest.Model, coregeneration.ModelHappyHorse11T2V)
	}
	referenceRequest := GenerationRequestFromMessage(payload, route, []string{"data:image/png;base64,AAAA"})
	if referenceRequest.Model != coregeneration.ModelHappyHorse11R2V {
		t.Fatalf("reference model = %q, want %q", referenceRequest.Model, coregeneration.ModelHappyHorse11R2V)
	}
}
