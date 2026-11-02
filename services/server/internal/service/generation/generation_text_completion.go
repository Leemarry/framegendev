package generation

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"

	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/multimodal"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/media"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/textcompletion"
)

// ErrTextRouteCannotReadImages 表示这次文本请求带了参考图，但选中的路由
// 没有视觉输入能力。它需要和「模型调用失败」区分开：前者是选错模型的
// 配置问题，重试没有意义，用户要换一条支持读图的路由。
var ErrTextRouteCannotReadImages = errors.New("text route cannot read image references")

// TextCompletionRequest requests a non-persisted text model completion.
type TextCompletionRequest struct {
	Prompt            string
	SystemInstruction string
	Executor          textcompletion.ExecutorType
	RouteID           string
	Model             string
	Params            map[string]any
	TryImageInput     bool
	// ReferenceURLs 把参考图随文本请求一起发给支持视觉的文本路由。
	// 只有模型路由（route）能读图，本地文本执行器一律不接收。
	ReferenceURLs []string
}

// CompleteText runs one text completion without creating a persisted generation task.
func (workflow *GenerationService) CompleteText(ctx context.Context, request TextCompletionRequest) (string, error) {
	if workflow == nil {
		return "", fmt.Errorf("generation service is nil")
	}
	var err error
	request.Executor, request.RouteID, request.Model, err = textcompletion.ResolveRouteSelection(request.Executor, request.RouteID, request.Model)
	if err != nil {
		return "", err
	}
	if len(request.ReferenceURLs) > 0 && textcompletion.IsLocalExecutor(request.Executor) {
		if workflow.textCompletion == nil {
			return "", fmt.Errorf("本地 Agent 不可用")
		}
		references, err := workflow.resolveTextCompletionReferences(request.ReferenceURLs)
		if err != nil {
			return "", err
		}
		result, err := workflow.textCompletion.Complete(ctx, textcompletion.Request{Prompt: request.Prompt, SystemInstruction: request.SystemInstruction, Executor: request.Executor, Model: request.Model, Params: request.Params, ReferenceURLs: references})
		if err != nil {
			return "", err
		}
		return result.Text, nil
	}
	if workflow.textCompletion != nil && len(request.ReferenceURLs) == 0 {
		result, err := workflow.textCompletion.Complete(ctx, textcompletion.Request{
			Prompt:            request.Prompt,
			SystemInstruction: request.SystemInstruction,
			Executor:          request.Executor,
			RouteID:           request.RouteID,
			Model:             request.Model,
			Params:            request.Params,
		})
		if err != nil {
			return "", err
		}
		return result.Text, nil
	}
	return workflow.completeTextWithRoute(ctx, request)
}

// SetCodexTextBackend enables route-first text completion with Codex fallback.
func (workflow *GenerationService) SetCodexTextBackend(
	backend textcompletion.Backend,
	available textcompletion.AvailabilityFunc,
) {
	if workflow == nil {
		return
	}
	routeBackend := textcompletion.BackendFunc(func(ctx context.Context, request textcompletion.Request) (textcompletion.Result, error) {
		text, err := workflow.completeTextWithRoute(ctx, TextCompletionRequest{
			Prompt:            request.Prompt,
			SystemInstruction: request.SystemInstruction,
			RouteID:           request.RouteID,
			Model:             request.Model,
			Params:            request.Params,
		})
		if err != nil {
			return textcompletion.Result{}, err
		}
		return textcompletion.Result{Text: text, Executor: textcompletion.ExecutorRoute, Model: request.Model}, nil
	})
	routeAvailable := func(_ context.Context, request textcompletion.Request) bool {
		_, err := workflow.resolveConfiguredTextRoute(request.RouteID)
		return err == nil
	}
	workflow.SetTextCompletionService(textcompletion.NewService(routeBackend, backend, routeAvailable, available))
}

// SetLocalTextBackend registers a local runtime and its live catalog during wiring.
func (workflow *GenerationService) SetLocalTextBackend(id textcompletion.ExecutorType, name string, backend textcompletion.Backend, available textcompletion.AvailabilityFunc, catalog textcompletion.CatalogFunc) {
	if workflow != nil && workflow.textCompletion != nil {
		workflow.textCompletion.Register(id, name, backend, available, catalog)
	}
}

// SetCodexTextCatalog supplies the native Codex model list to local text tools.
func (workflow *GenerationService) SetCodexTextCatalog(catalog textcompletion.CatalogFunc) {
	if workflow != nil && workflow.textCompletion != nil {
		workflow.textCompletion.SetCatalog(textcompletion.ExecutorCodex, catalog)
	}
}

// LocalTextAgents returns installed and configured local text runtimes.
func (workflow *GenerationService) LocalTextAgents(ctx context.Context) []textcompletion.LocalAgent {
	if workflow == nil || workflow.textCompletion == nil {
		return []textcompletion.LocalAgent{}
	}
	return workflow.textCompletion.LocalAgents(ctx)
}

// TextExecutors reports which internal text executors can run right now. It
// mirrors the picker in the UI so an option is only offered when it will work.
func (workflow *GenerationService) TextExecutors(ctx context.Context) map[string]bool {
	if workflow == nil || workflow.textCompletion == nil {
		return map[string]bool{}
	}
	available := workflow.textCompletion.AvailableExecutors(ctx)
	executors := make(map[string]bool, len(available))
	for executor, ok := range available {
		executors[string(executor)] = ok
	}
	return executors
}

func (workflow *GenerationService) completeTextWithRoute(ctx context.Context, request TextCompletionRequest) (string, error) {
	prompt := strings.TrimSpace(request.Prompt)
	if prompt == "" {
		return "", fmt.Errorf("prompt is required")
	}
	if system := strings.TrimSpace(request.SystemInstruction); system != "" && !request.TryImageInput {
		// The generation route only carries one prompt field; keep the planner's
		// output contract in front of the user/storyboard data.
		prompt = system + "\n\n" + prompt
	}
	route, err := workflow.resolveTextRouteForRequest(request.RouteID, len(request.ReferenceURLs) > 0 && !request.TryImageInput)
	if err != nil {
		return "", err
	}
	referenceURLs, err := workflow.resolveTextCompletionReferences(request.ReferenceURLs)
	if err != nil {
		return "", err
	}
	if request.TryImageInput && len(referenceURLs) > 0 {
		provider, err := workflow.newMultimodalProvider(ctx, route)
		if err != nil {
			return "", err
		}
		messages := imageAttemptMessages(request.SystemInstruction, prompt, referenceURLs)
		model := strings.TrimSpace(request.Model)
		if model == "" {
			model = route.Model
		}
		runCtx, cancel := context.WithTimeout(ctx, generationRequestTimeout)
		defer cancel()
		response, err := provider.Generate(runCtx, multimodal.GenerateRequest{Messages: messages, Options: multimodal.GenerateOptions{Model: model, Metadata: map[string]any{"try_image_input": true}}})
		if err != nil {
			return "", err
		}
		return textFromMultimodalResponse(response), nil
	}
	provider, err := workflow.newGenerationProvider(route)
	if err != nil {
		return "", err
	}
	model := strings.TrimSpace(request.Model)
	if model == "" {
		model = route.Model
	}
	runCtx, cancel := context.WithTimeout(ctx, generationRequestTimeout)
	defer cancel()
	generationRequest := coregeneration.Request{
		Kind:          coregeneration.KindText,
		RouteID:       route.ID,
		FamilyID:      route.FamilyID,
		VersionID:     route.VersionID,
		Provider:      route.Provider,
		ModelID:       route.LegacyModelID,
		Model:         model,
		Prompt:        prompt,
		Params:        request.Params,
		ReferenceURLs: referenceURLs,
	}
	streamProvider, ok := provider.(coregeneration.TextStreamProvider)
	if ok {
		stream, err := streamProvider.GenerateTextStream(runCtx, generationRequest)
		if err != nil && !errors.Is(err, coregeneration.ErrTextStreamingUnsupported) {
			return "", err
		}
		if err == nil {
			defer stream.Close()

			var builder strings.Builder
			for {
				event, err := stream.Recv()
				if err == io.EOF {
					break
				}
				if err != nil {
					return "", err
				}
				builder.WriteString(event.Delta)
				if event.Done {
					break
				}
			}
			return builder.String(), nil
		}
	}

	response, err := provider.Generate(runCtx, generationRequest)
	if err != nil {
		return "", err
	}
	return response.Text, nil
}

func imageAttemptMessages(instruction, prompt string, references []string) []multimodal.Message {
	var messages []multimodal.Message
	if instruction = strings.TrimSpace(instruction); instruction != "" {
		messages = append(messages, multimodal.Message{Role: multimodal.RoleSystem, Parts: []multimodal.Part{{Modality: multimodal.ModalityText, Text: instruction}}})
	}
	parts := []multimodal.Part{{Modality: multimodal.ModalityText, Text: prompt}}
	for _, reference := range references {
		parts = append(parts, multimodal.Part{Modality: multimodal.ModalityImage, URI: reference})
	}
	return append(messages, multimodal.Message{Role: multimodal.RoleUser, Parts: parts})
}

// resolveTextCompletionReferences turns local library URLs into inline data URIs.
//
// 文本模型拿不到本机的 `/api/v1/media-assets/...` 地址，原样发出去等于没给图；
// 远程地址与 data URI 直接透传。
func (workflow *GenerationService) resolveTextCompletionReferences(values []string) ([]string, error) {
	if len(values) == 0 {
		return nil, nil
	}
	resolved := make([]string, 0, len(values))
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value == "" {
			continue
		}
		assetID := libraryAssetIDFromGenerationAssetURL(value)
		if assetID == "" || workflow.mediaAssets == nil {
			resolved = append(resolved, value)
			continue
		}
		asset, found, err := workflow.mediaAssets.Get(assetID)
		if err != nil {
			return nil, err
		}
		if !found {
			return nil, fmt.Errorf("media asset %q was not found", assetID)
		}
		if asset.Kind == string(coregeneration.KindImage) {
			dataURI, err := workflow.mediaAssets.CompressedImageDataURIValue(
				asset,
				media.DefaultReferenceImageCompressionOptions(),
			)
			if err != nil {
				return nil, fmt.Errorf("reading media asset %q: %w", assetID, err)
			}
			resolved = append(resolved, dataURI)
			continue
		}
		dataURI, err := workflow.mediaAssets.DataURIValue(asset)
		if err != nil {
			return nil, fmt.Errorf("reading media asset %q: %w", assetID, err)
		}
		resolved = append(resolved, dataURI)
	}
	if len(resolved) == 0 {
		return nil, nil
	}
	return resolved, nil
}

// resolveConfiguredTextRoute picks a configured text route, ignoring vision support.
func (workflow *GenerationService) resolveConfiguredTextRoute(routeID string) (coregeneration.ModelRoute, error) {
	return workflow.resolveTextRouteForRequest(routeID, false)
}

// resolveTextRouteForRequest picks a configured text route for one request.
//
// requireVision 为 true 时（这次请求带了参考图），显式指定的路由必须能读图，
// 自动挑选也只在能读图的路由里选。一条都没有就返回 ErrTextRouteCannotReadImages，
// 而不是随便挑一条、再让模型调用以一句含糊的失败收场：那时候用户看到的是
// 「文本模型调用失败」，根本猜不到是自己只配了 DeepSeek 的 key。
func (workflow *GenerationService) resolveTextRouteForRequest(routeID string, requireVision bool) (coregeneration.ModelRoute, error) {
	routeID = strings.TrimSpace(routeID)
	if routeID != "" {
		route, ok := workflow.findGenerationRoute(routeID)
		if !ok {
			return coregeneration.ModelRoute{}, fmt.Errorf("unknown generation route %q", routeID)
		}
		if route.Kind != coregeneration.KindText {
			return coregeneration.ModelRoute{}, fmt.Errorf("generation route %q is not a text route", route.ID)
		}
		if requireVision && !route.VisionCapable {
			return coregeneration.ModelRoute{}, fmt.Errorf("%w: route %q", ErrTextRouteCannotReadImages, route.ID)
		}
		return route, workflow.requireGenerationRouteConfigured(route)
	}

	preferredRouteIDs := []string{
		coregeneration.RouteOfficialGPT55Text,
		coregeneration.RouteOfficialGPT54Text,
		coregeneration.RouteOfficialGPT54MiniText,
		coregeneration.RouteOfficialGPT5MiniText,
		coregeneration.RouteOfficialGPT41MiniText,
		coregeneration.RouteOfficialGemini35FlashText,
		coregeneration.RouteOfficialGemini31ProText,
		coregeneration.RouteOfficialGemini31FlashLiteText,
		coregeneration.RouteOfficialMiniMaxM3Text,
		coregeneration.RouteOfficialMiniMaxM27Text,
		coregeneration.RouteOfficialMiniMaxM27HighspeedText,
		coregeneration.RouteOfficialDeepSeekV4FlashText,
		coregeneration.RouteOfficialDeepSeekV4ProText,
		coregeneration.RouteOpenRouterGPT55Text,
		coregeneration.RouteOpenRouterGPT54Text,
		coregeneration.RouteOpenRouterGPT54MiniText,
		coregeneration.RouteOpenRouterGPT5MiniText,
		coregeneration.RouteOpenRouterGPT41MiniText,
		coregeneration.RouteOpenRouterGemini35FlashText,
		coregeneration.RouteOpenRouterGemini31ProText,
		coregeneration.RouteOpenRouterGemini31FlashLiteText,
		coregeneration.RouteOpenRouterMiniMaxM3Text,
		coregeneration.RouteOpenRouterMiniMaxM27Text,
		coregeneration.RouteOpenRouterMiniMaxM27HighspeedText,
		coregeneration.RouteOpenRouterDeepSeekV4FlashText,
		coregeneration.RouteOpenRouterDeepSeekV4ProText,
		coregeneration.RouteDMXGPT55Text,
		coregeneration.RouteDMXGPT54Text,
		coregeneration.RouteDMXGPT54MiniText,
		coregeneration.RouteDMXGemini35FlashText,
		coregeneration.RouteDMXGemini31ProText,
		coregeneration.RouteDMXGemini31FlashLiteText,
		coregeneration.RouteDMXMiniMaxM3Text,
		coregeneration.RouteDMXMiniMaxM27Text,
		coregeneration.RouteDMXMiniMaxM27HighspeedText,
		coregeneration.RouteDMXDeepSeekV4FlashText,
		coregeneration.RouteDMXDeepSeekV4ProText,
		coregeneration.RouteDMXGPT41MiniText,
	}
	for _, candidateID := range preferredRouteIDs {
		route, ok := coregeneration.FindRoute(candidateID)
		if ok && workflow.textRouteUsable(route, requireVision) {
			return route, nil
		}
	}
	for _, route := range coregeneration.Routes() {
		if workflow.textRouteUsable(route, requireVision) {
			return route, nil
		}
	}
	if requireVision {
		return coregeneration.ModelRoute{}, fmt.Errorf(
			"%w: no configured text route accepts images",
			ErrTextRouteCannotReadImages,
		)
	}
	route, ok := coregeneration.DefaultRoute(coregeneration.KindText)
	if !ok {
		return coregeneration.ModelRoute{}, fmt.Errorf("no text generation route is available")
	}
	return route, workflow.requireGenerationRouteConfigured(route)
}

// textRouteUsable reports whether a route can serve this text request as configured.
func (workflow *GenerationService) textRouteUsable(route coregeneration.ModelRoute, requireVision bool) bool {
	if route.Kind != coregeneration.KindText {
		return false
	}
	if requireVision && !route.VisionCapable {
		return false
	}
	return workflow.generationRouteConfigured(route)
}

// TextRouteForAgentRuntimeModel maps an ACP runtime model value like
// "mediago/deepseek-v4-flash" back to a generation text route.
func TextRouteForAgentRuntimeModel(value string) (string, string, bool) {
	provider, model, ok := strings.Cut(strings.TrimSpace(value), "/")
	if !ok {
		return "", "", false
	}
	provider, ok = generationProviderForAgentRuntimeProvider(provider)
	if !ok {
		return "", "", false
	}
	model = strings.TrimSpace(model)
	if model == "" {
		return "", "", false
	}
	for _, route := range coregeneration.Routes() {
		if route.Kind == coregeneration.KindText &&
			route.Provider == provider &&
			strings.EqualFold(strings.TrimSpace(route.Model), model) {
			return route.ID, route.Model, true
		}
	}
	return "", "", false
}

func generationProviderForAgentRuntimeProvider(provider string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(provider)) {
	case coregeneration.ProviderMediago:
		return coregeneration.ProviderMediago, true
	case "dmxapi", coregeneration.ProviderDMX:
		return coregeneration.ProviderDMX, true
	case coregeneration.ProviderOpenRouter:
		return coregeneration.ProviderOpenRouter, true
	case coregeneration.ProviderOpenAI:
		return coregeneration.ProviderOpenAI, true
	case "minimax-cn", coregeneration.ProviderMiniMax:
		return coregeneration.ProviderMiniMax, true
	case coregeneration.ProviderDeepSeek:
		return coregeneration.ProviderDeepSeek, true
	case coregeneration.ProviderGoogle:
		return coregeneration.ProviderGoogle, true
	default:
		return "", false
	}
}
