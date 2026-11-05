package custom

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math"
	mathrand "math/rand"
	"mime/multipart"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/internal/adapterutil"
)

// ComfyUIProvider runs a workflow the user exported from a local or self-hosted
// ComfyUI instance with "Save (API Format)".
//
// ComfyUI has no request schema: the workflow JSON *is* the request, and every
// model has a different graph. So instead of mapping params onto a fixed body,
// this provider replaces declared placeholders inside the exported workflow and
// posts the result unchanged. That is what makes one adapter serve text-to-video,
// image-to-video and upscalers without a code path per workflow.
type ComfyUIProvider struct {
	Definition Definition
	Model      Model
	Client     *http.Client
}

// Name returns the custom provider identity.
func (p *ComfyUIProvider) Name() string { return p.Definition.ProviderID() }

// ComfyUI has no per-model endpoint layout, so these are fixed.
const (
	comfyUploadPath  = "/upload/image"
	comfyPromptPath  = "/prompt"
	comfyHistoryPath = "/history/"
	comfyViewPath    = "/view"
)

// comfyPlaceholderPattern matches any {{name}} slot. Detection is a pattern rather
// than a fixed list so an unsupported name is reported as such instead of failing
// later as invalid JSON.
var comfyPlaceholderPattern = regexp.MustCompile(`\{\{[A-Za-z0-9_]+\}\}`)

// Generate uploads any reference material, fills the workflow, and submits it.
func (p *ComfyUIProvider) Generate(ctx context.Context, request generation.Request) (generation.Response, error) {
	if strings.TrimSpace(request.Prompt) == "" {
		return generation.Response{}, generation.ErrMissingPrompt
	}
	if request.Model != "" && request.Model != p.Model.ID {
		return generation.Response{}, fmt.Errorf("请求模型与配置不一致")
	}
	var err error
	request, err = prepareModelRequest(p.Definition, p.Model, request)
	if err != nil {
		return generation.Response{}, err
	}
	references := adapterutil.CompactStrings(request.ReferenceURLs)
	if len(references) > p.Model.MaxReferenceImages {
		return generation.Response{}, fmt.Errorf("参考素材最多 %d 个", p.Model.MaxReferenceImages)
	}

	images := make([]string, 0, len(references))
	for index, reference := range references {
		name, err := p.upload(ctx, index+1, reference)
		if err != nil {
			return generation.Response{}, err
		}
		images = append(images, name)
	}

	text, err := p.workflowText(request, images)
	if err != nil {
		return generation.Response{}, err
	}
	var workflow any
	if err := json.Unmarshal([]byte(text), &workflow); err != nil {
		return generation.Response{}, fmt.Errorf("工作流不是有效 JSON: %w", err)
	}
	body, err := json.Marshal(map[string]any{"prompt": workflow, "client_id": "framegendev"})
	if err != nil {
		return generation.Response{}, err
	}
	resp, err := Request(ctx, p.Client, p.Definition.BaseURL, comfyPromptPath, ComfyUI, "", "application/json", bytes.NewReader(body))
	if err != nil {
		return generation.Response{}, err
	}
	defer resp.Body.Close()

	var result struct {
		PromptID   string         `json:"prompt_id"`
		NodeErrors map[string]any `json:"node_errors"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(&result); err != nil {
		return generation.Response{}, fmt.Errorf("ComfyUI 返回了无效 JSON")
	}
	if len(result.NodeErrors) > 0 {
		return generation.Response{}, fmt.Errorf("ComfyUI 拒绝了工作流: %s", SafeError(comfyNodeErrors(result.NodeErrors), ""))
	}
	if result.PromptID == "" {
		return generation.Response{}, fmt.Errorf("ComfyUI 未返回任务 ID")
	}
	return generation.Response{
		ID:     adapterutil.JoinTaskID(taskPrefix(request), result.PromptID),
		Status: "submitted",
		Model:  p.Model.ID,
	}, nil
}

// Get performs one history query. A background poller drives the repetition, so
// this never blocks on the instance.
func (p *ComfyUIProvider) Get(ctx context.Context, id string) (generation.Response, error) {
	_, taskID := adapterutil.SplitTaskID(strings.TrimSpace(id))
	if taskID == "" {
		return generation.Response{}, fmt.Errorf("任务 ID 无效")
	}
	path := comfyHistoryPath + url.PathEscape(taskID)
	resp, err := Request(ctx, p.Client, p.Definition.BaseURL, path, ComfyUI, "", "", nil)
	if err != nil {
		return generation.Response{}, err
	}
	defer resp.Body.Close()

	var histories map[string]comfyHistory
	if err := json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(&histories); err != nil {
		return generation.Response{}, fmt.Errorf("ComfyUI 任务状态返回了无效 JSON")
	}
	running := generation.Response{ID: adapterutil.JoinTaskID("", taskID), Status: "running", Model: p.Model.ID}
	entry, found := histories[taskID]
	if !found {
		// ComfyUI only writes a history entry once the prompt has run, so a miss
		// means the task is still queued or executing.
		return running, nil
	}
	if entry.Status.StatusStr == "error" {
		return generation.Response{ID: running.ID, Status: "failed", Model: p.Model.ID,
			Metadata: map[string]any{"error": "ComfyUI 执行失败: " + SafeError(comfyErrorMessage(entry.Status.Messages), "")}}, nil
	}
	if !entry.Status.Completed {
		return running, nil
	}
	asset, ok := entry.asset(p.Model.Kind)
	if !ok {
		return generation.Response{ID: running.ID, Status: "failed", Model: p.Model.ID,
			Metadata: map[string]any{"error": "工作流已完成但没有输出，请确认工作流包含预览或保存节点"}}, nil
	}
	return generation.Response{
		ID:     adapterutil.JoinTaskID("", taskID),
		Status: "completed",
		Model:  p.Model.ID,
		Assets: []generation.Asset{{Kind: p.Model.Kind, URL: p.viewURL(asset)}},
	}, nil
}

// workflowText fills the workflow with this request's values.
//
// Scalar slots are textual, so a string slot must sit between the quotes of a JSON
// string ("{{prompt}}") while a numeric one stands alone ({{seed}}). Reference slots
// are bound structurally instead: a slot left unused removes the LoadImage node that
// held it, which is what lets one model serve text-to-video, first-frame and
// first/last-frame without three near-identical entries.
func (p *ComfyUIProvider) workflowText(request generation.Request, images []string) (string, error) {
	values := map[string]string{
		"{{prompt}}":          comfyString(request.Prompt),
		"{{negative_prompt}}": comfyString(adapterutil.ParamString(request.Params, "negativePrompt")),
		"{{seed}}":            comfySeed(request.Params),
	}
	if p.Model.FrameGrid != nil {
		values["{{fps}}"] = strconv.FormatFloat(p.Model.FrameGrid.FPS, 'f', -1, 64)
	}
	if pair, ok := p.resolveSize(request.Params); ok {
		values["{{width}}"] = strconv.Itoa(pair[0])
		values["{{height}}"] = strconv.Itoa(pair[1])
	}
	if length, ok := p.resolveLength(request.Params); ok {
		values["{{length}}"] = length
	}
	if seconds, err := strconv.ParseFloat(adapterutil.ParamString(request.Params, "duration"), 64); err == nil && seconds > 0 && !math.IsNaN(seconds) && !math.IsInf(seconds, 0) {
		values["{{duration}}"] = strconv.FormatFloat(seconds, 'f', -1, 64)
	}

	text := comfySubstitute(comfyCleanWorkflow(p.Model.Workflow), values)
	if leftover := comfyLeftoverPlaceholder(text); leftover != "" {
		return "", fmt.Errorf("工作流里的占位符 %s 没有对应取值：%s", leftover, comfyMissingHint(leftover))
	}
	var workflow map[string]any
	if err := json.Unmarshal([]byte(text), &workflow); err != nil {
		return "", fmt.Errorf("占位符替换后工作流不是有效 JSON，请确认文本占位符写在引号内")
	}
	if err := comfyBindReferences(workflow, images, adapterutil.ParamString(request.Params, "videoMode")); err != nil {
		return "", err
	}
	encoded, err := json.Marshal(workflow)
	if err != nil {
		return "", fmt.Errorf("工作流无法序列化: %w", err)
	}
	return string(encoded), nil
}

// resolveSize turns the declared resolution and ratio into the pixels a workflow
// needs. Declared presets win, so the picker and the request cannot disagree; raw
// width/height remain for a workflow that declares no pixel table.
func (p *ComfyUIProvider) resolveSize(params map[string]any) ([2]int, bool) {
	if len(p.Model.Pixels) > 0 {
		return p.Model.Pixels.Pixel(adapterutil.ParamString(params, "resolution"), adapterutil.ParamString(params, "aspectRatio"))
	}
	width := adapterutil.ParamIntPointer(params, "width")
	height := adapterutil.ParamIntPointer(params, "height")
	if width != nil && height != nil && *width > 0 && *height > 0 {
		return [2]int{*width, *height}, true
	}
	return [2]int{}, false
}

// resolveLength turns the requested duration in seconds into a frame count.
func (p *ComfyUIProvider) resolveLength(params map[string]any) (string, bool) {
	grid := p.Model.FrameGrid
	if grid == nil {
		if length := adapterutil.ParamIntPointer(params, "length"); length != nil && *length > 0 {
			return strconv.Itoa(*length), true
		}
		return "", false
	}
	seconds, err := strconv.ParseFloat(adapterutil.ParamString(params, "duration"), 64)
	if err != nil {
		return "", false
	}
	frames := grid.Frames(seconds)
	if frames <= 0 {
		return "", false
	}
	return strconv.Itoa(frames), true
}

// comfyMissingHint explains how to supply a placeholder that ended up without a
// value, so the error names the missing declaration instead of only the symptom.
func comfyMissingHint(placeholder string) string {
	switch placeholder {
	case "{{width}}", "{{height}}":
		return "请在模型里声明分辨率与画面比例（pixels），或直接给宽度和高度"
	case "{{length}}":
		return "请在模型里声明时长（durations）与帧数网格（frameGrid），或直接给帧数"
	}
	return "请在模型里声明对应参数"
}

// comfyBindReferences fills numbered image slots with uploaded file names and drops
// the nodes whose slot went unused. Only the LoadImage convention is bound: a node
// whose "image" input is exactly an image placeholder.
func comfyBindReferences(workflow map[string]any, images []string, mode string) error {
	names := map[string]string{}
	if len(images) > 0 {
		// {{image}} is the shorthand for the first reference.
		names["{{image}}"] = images[0]
	}
	for index, name := range images {
		names[fmt.Sprintf("{{image_%d}}", index+1)] = name
	}
	if len(images) > 0 && videoModes[mode].frames {
		if mode == "startFrameOptional" && len(images) == 1 {
			names["{{last_frame}}"] = images[0]
		} else {
			names["{{first_frame}}"] = images[0]
			if len(images) > 1 {
				names["{{last_frame}}"] = images[1]
			}
		}
	}

	pruned := map[string]bool{}
	bound := 0
	for id, node := range workflow {
		inputs := comfyNodeInputs(node)
		if inputs == nil {
			continue
		}
		slot, ok := inputs["image"].(string)
		if !ok || !comfyIsImagePlaceholder(slot) {
			continue
		}
		if name, found := names[slot]; found {
			inputs["image"] = name
			bound++
			continue
		}
		pruned[id] = true
	}
	if len(images) > 0 && bound == 0 {
		return fmt.Errorf("工作流没有可用的参考图输入：请把参考素材数量设为 0，或在工作流里放一个 LoadImage 节点并使用 {{image_1}}")
	}
	for id := range pruned {
		delete(workflow, id)
	}
	if len(pruned) > 0 {
		// A dropped node leaves dangling links behind, e.g. first_frame: ["16", 0].
		for _, node := range workflow {
			inputs := comfyNodeInputs(node)
			if inputs == nil {
				continue
			}
			for key, value := range inputs {
				link, ok := value.([]any)
				if !ok || len(link) != 2 {
					continue
				}
				if target, ok := link[0].(string); ok && pruned[target] {
					delete(inputs, key)
				}
			}
		}
	}
	if leftover := comfyLeftoverImagePlaceholder(workflow); leftover != "" {
		return fmt.Errorf("工作流里的 %s 只能用在 LoadImage 节点的 image 输入上", leftover)
	}
	return nil
}

// comfyLeftoverImagePlaceholder reports an image slot still present after binding,
// which means it sits somewhere other than a LoadImage input and would have been
// submitted as literal text.
func comfyLeftoverImagePlaceholder(workflow map[string]any) string {
	encoded, err := json.Marshal(workflow)
	if err != nil {
		return ""
	}
	for _, match := range comfyPlaceholderPattern.FindAllString(string(encoded), -1) {
		if comfyIsImagePlaceholder(match) {
			return match
		}
	}
	return ""
}

// comfyNodeInputs returns a node's inputs map, or nil when the entry is not a node.
func comfyNodeInputs(node any) map[string]any {
	entry, ok := node.(map[string]any)
	if !ok {
		return nil
	}
	inputs, ok := entry["inputs"].(map[string]any)
	if !ok {
		return nil
	}
	return inputs
}

// comfyIsImagePlaceholder reports whether a value is an {{image}} or {{image_N}} slot.
func comfyIsImagePlaceholder(value string) bool {
	if value == "{{image}}" || value == "{{first_frame}}" || value == "{{last_frame}}" {
		return true
	}
	index, err := strconv.Atoi(strings.TrimSuffix(strings.TrimPrefix(value, "{{image_"), "}}"))
	return strings.HasPrefix(value, "{{image_") && strings.HasSuffix(value, "}}") && err == nil && index >= 1 && index <= 30
}

// comfySeed picks the requested seed, or a random one when the caller asked for -1.
func comfySeed(params map[string]any) string {
	if value := adapterutil.ParamIntPointer(params, "seed"); value != nil && *value >= 0 {
		return strconv.Itoa(*value)
	}
	// Keep automatically generated seeds within the exact integer range shared by
	// ComfyUI JavaScript clients and nodes that enforce a 53-bit maximum.
	return strconv.FormatInt(mathrand.Int63n(1<<53), 10)
}

// comfyCleanWorkflow strips the UTF-8 BOM that Windows editors prepend, which would
// otherwise make an otherwise valid workflow unparseable.
func comfyCleanWorkflow(text string) string {
	return strings.TrimSpace(strings.TrimPrefix(text, "\ufeff"))
}

// comfySubstitute replaces every declared placeholder. Placeholder names never
// overlap each other, so replacement order does not matter.
func comfySubstitute(text string, values map[string]string) string {
	for key, value := range values {
		text = strings.ReplaceAll(text, key, value)
	}
	return text
}

// comfyProbeValues are stand-ins used to check a workflow before it is saved: a
// workflow still holding placeholders is not valid JSON by itself.
func comfyProbeValues() map[string]string {
	values := map[string]string{
		"{{prompt}}":          "prompt",
		"{{negative_prompt}}": "",
		"{{seed}}":            "0",
		"{{width}}":           "1",
		"{{height}}":          "1",
		"{{length}}":          "1",
		"{{duration}}":        "4",
		"{{fps}}":             "24",
		"{{image}}":           "reference.png",
		"{{first_frame}}":     "reference.png",
		"{{last_frame}}":      "reference.png",
	}
	for index := 1; index <= 30; index++ {
		values[fmt.Sprintf("{{image_%d}}", index)] = "reference.png"
	}
	return values
}

// upload copies one reference into the instance input directory and returns the
// widget value a LoadImage node expects.
func (p *ComfyUIProvider) upload(ctx context.Context, index int, reference string) (string, error) {
	mimeType, data, err := adapterutil.ReadImageReference(ctx, p.Client, reference, func(response *http.Response) error {
		raw, _ := io.ReadAll(io.LimitReader(response.Body, 4096))
		return fmt.Errorf("HTTP %d: %s", response.StatusCode, SafeError(string(raw), ""))
	})
	if err != nil {
		return "", fmt.Errorf("读取参考素材失败: %w", err)
	}

	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	var nonce [16]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return "", fmt.Errorf("生成参考素材文件名失败: %w", err)
	}
	part, err := writer.CreateFormFile("image", fmt.Sprintf("framegendev-%s-%d%s", hex.EncodeToString(nonce[:]), index, adapterutil.ImageExtension(mimeType)))
	if err != nil {
		return "", fmt.Errorf("构造参考素材上传失败: %w", err)
	}
	if _, err := part.Write(data); err != nil {
		return "", fmt.Errorf("构造参考素材上传失败: %w", err)
	}
	if err := writer.WriteField("overwrite", "false"); err != nil {
		return "", fmt.Errorf("构造参考素材上传失败: %w", err)
	}
	if err := writer.Close(); err != nil {
		return "", fmt.Errorf("构造参考素材上传失败: %w", err)
	}

	resp, err := Request(ctx, p.Client, p.Definition.BaseURL, comfyUploadPath, ComfyUI, "", writer.FormDataContentType(), &body)
	if err != nil {
		return "", fmt.Errorf("上传参考素材失败: %w", err)
	}
	defer resp.Body.Close()

	var result struct {
		Name      string `json:"name"`
		Subfolder string `json:"subfolder"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&result); err != nil {
		return "", fmt.Errorf("上传参考素材返回了无效 JSON")
	}
	name := strings.TrimSpace(result.Name)
	if name == "" {
		return "", fmt.Errorf("上传参考素材未返回文件名")
	}
	if subfolder := strings.Trim(strings.TrimSpace(result.Subfolder), "/"); subfolder != "" {
		return subfolder + "/" + name, nil
	}
	return name, nil
}

// viewURL is the public address ComfyUI serves one output file from.
func (p *ComfyUIProvider) viewURL(asset comfyAsset) string {
	query := url.Values{}
	query.Set("filename", asset.Filename)
	query.Set("subfolder", asset.Subfolder)
	query.Set("type", asset.Type)
	return strings.TrimRight(p.Definition.BaseURL, "/") + comfyViewPath + "?" + query.Encode()
}

// comfyAsset is one output file as ComfyUI lists it in a history entry.
type comfyAsset struct {
	Filename  string `json:"filename"`
	Subfolder string `json:"subfolder"`
	Type      string `json:"type"`
}

// comfyHistory is one finished (or errored) prompt.
type comfyHistory struct {
	Status struct {
		Completed bool   `json:"completed"`
		StatusStr string `json:"status_str"`
		Messages  []any  `json:"messages"`
	} `json:"status"`
	Outputs map[string]struct {
		Videos []comfyAsset `json:"videos"`
		Gifs   []comfyAsset `json:"gifs"`
		Images []comfyAsset `json:"images"`
	} `json:"outputs"`
}

// asset picks the output matching the declared kind. Video workflows usually
// publish under "gifs" even when the file is an mp4, so both are accepted and the
// kind only decides the preference order.
func (h comfyHistory) asset(kind generation.Kind) (comfyAsset, bool) {
	groups := [][]comfyAsset{}
	for _, output := range h.Outputs {
		if kind == generation.KindImage {
			groups = append(groups, output.Images, output.Gifs, output.Videos)
			continue
		}
		groups = append(groups, output.Videos, output.Gifs, output.Images)
	}
	for _, group := range groups {
		for _, asset := range group {
			if strings.TrimSpace(asset.Filename) != "" {
				return asset, true
			}
		}
	}
	return comfyAsset{}, false
}

// comfyString renders value as the content of a JSON string literal, so it can be
// substituted between the quotes the workflow author already wrote.
func comfyString(value string) string {
	encoded, err := json.Marshal(value)
	if err != nil || len(encoded) < 2 {
		return ""
	}
	return string(encoded[1 : len(encoded)-1])
}

// comfyLeftoverPlaceholder reports the first placeholder still present after
// substitution: either the model did not supply a value it needs, or the name is not
// one this adapter knows. Image slots are excluded because they are bound later,
// structurally.
func comfyLeftoverPlaceholder(text string) string {
	for _, match := range comfyPlaceholderPattern.FindAllString(text, -1) {
		if !comfyIsImagePlaceholder(match) {
			return match
		}
	}
	return ""
}

// comfyNodeErrors renders the rejection reasons ComfyUI reports per node.
func comfyNodeErrors(errors map[string]any) string {
	parts := make([]string, 0, len(errors))
	for node, detail := range errors {
		encoded, err := json.Marshal(detail)
		if err != nil {
			continue
		}
		parts = append(parts, "节点 "+node+": "+string(encoded))
	}
	return strings.Join(parts, "; ")
}

// comfyErrorMessage renders the execution error ComfyUI attaches to a failed prompt.
func comfyErrorMessage(messages []any) string {
	if len(messages) == 0 {
		return "未返回错误详情"
	}
	encoded, err := json.Marshal(messages)
	if err != nil {
		return "未返回错误详情"
	}
	return string(encoded)
}
