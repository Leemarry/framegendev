package generation

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"

	coregeneration "github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/http/dto"
)

// freezeProjectStyle resolves a user's selection once, before a task or batch
// is accepted. A nil selection preserves the behavior of older clients.
func (workflow *GenerationService) freezeProjectStyle(request *GenerationMessageRequest) error {
	selection := request.ProjectStyle
	if selection == nil {
		return nil
	}
	if request.Kind != "" && request.Kind != "image" {
		return fmt.Errorf("项目风格仅适用于图片生成")
	}
	switch selection.Mode {
	case "none":
		request.ProjectStyle = &dto.GenerationProjectStyleSelection{Mode: "resolved"}
		return nil
	case "resolved":
		if selection.Snapshot != nil && (strings.TrimSpace(selection.Snapshot.Version) == "" || strings.TrimSpace(selection.Snapshot.Prompt) == "") {
			return fmt.Errorf("项目风格快照无效")
		}
		return nil
	case "current", "version":
	default:
		return fmt.Errorf("未知的项目风格选择")
	}
	projectID := GenerationProjectIDForRequest(request.ProjectID, request.ScopeID)
	if projectID == "" {
		return fmt.Errorf("选择项目风格需要项目")
	}
	resolver, ok := workflow.documents.(GenerationProjectConfigResolver)
	if !ok {
		return fmt.Errorf("项目风格服务不可用")
	}
	config, err := resolver.LoadProjectConfig(projectID)
	if err != nil {
		return fmt.Errorf("读取项目风格: %w", err)
	}
	var selected *dto.GenerationProjectStyleSnapshot
	for i := len(config.StyleVersions) - 1; i >= 0; i-- {
		var candidate dto.GenerationProjectStyleSnapshot
		var state struct {
			Deleted bool `json:"deleted"`
		}
		if err := json.Unmarshal(config.StyleVersions[i], &candidate); err != nil || strings.TrimSpace(candidate.Version) == "" || strings.TrimSpace(candidate.Prompt) == "" {
			return fmt.Errorf("项目风格版本数据无效，请检查项目配置")
		}
		if err := json.Unmarshal(config.StyleVersions[i], &state); err != nil {
			return fmt.Errorf("项目风格版本数据无效，请检查项目配置")
		}
		if state.Deleted {
			continue
		}
		if selection.Mode == "current" || candidate.Version == selection.Version {
			selected = &candidate
			break
		}
	}
	if selection.Mode == "version" && selected == nil {
		return fmt.Errorf("找不到所选项目风格版本")
	}
	request.ProjectStyle = &dto.GenerationProjectStyleSelection{Mode: "resolved", Snapshot: selected, UseReference: selection.UseReference}
	return nil
}

func (workflow *GenerationService) projectStyleReferenceInstruction(request GenerationMessageRequest) string {
	style := request.ProjectStyle
	if style == nil || !style.UseReference || style.Snapshot == nil || len(style.Snapshot.ReferenceAssetIDs) == 0 {
		return ""
	}
	styleIDs := map[string]bool{}
	for _, id := range request.ProjectStyleResolvedReferenceIDs {
		styleIDs["asset:"+strings.TrimSpace(id)] = true
	}
	var labels []string
	for _, slot := range workflow.generationReferenceSlots(request) {
		if slot.Kind == "image" && styleIDs[slot.SourceKey] {
			labels = append(labels, "第"+strconv.Itoa(slot.Number)+"张参考图")
		}
	}
	if len(labels) == 0 {
		return ""
	}
	return strings.Join(labels, "、") + "用于参考整体画风、色彩与渲染；角色、场景和道具以各自的描述与参考图为准。若同一图片同时被指定为对象参考，也保留其对象信息。"
}

func (workflow *GenerationService) addProjectStyleReferences(request *GenerationMessageRequest, route coregeneration.ModelRoute) error {
	style := request.ProjectStyle
	if style == nil || !style.UseReference || style.Snapshot == nil || len(style.Snapshot.ReferenceAssetIDs) == 0 {
		return nil
	}
	if route.Kind != coregeneration.KindImage || !route.SupportsReferenceURLs || route.ReferenceCapability == "unknown" || route.ReferenceCapability == "unsupported" {
		return fmt.Errorf("所选模型未确认支持风格参考图，请关闭风格参考图或更换模型")
	}
	if workflow.mediaAssets == nil {
		return fmt.Errorf("素材库不可用，无法读取风格参考图")
	}
	metadata := map[string]mediamcp.ProjectStyleAssetReference{}
	for _, reference := range style.Snapshot.ReferenceAssets {
		if reference.AssetID == "" || metadata[reference.AssetID].AssetID != "" {
			return fmt.Errorf("风格参考图的项目文件记录无效")
		}
		metadata[reference.AssetID] = reference
	}
	request.ProjectStyleResolvedReferenceIDs = nil
	for _, id := range style.Snapshot.ReferenceAssetIDs {
		if snapshot, ok := metadata[id]; ok {
			resolvedID, err := workflow.mediaAssets.RestoreProjectStyleReference(request.ProjectID, snapshot)
			if err != nil {
				return fmt.Errorf("恢复风格参考图 %q: %w", id, err)
			}
			request.ReferenceAssetIDs = uniqueCompactStrings(append(request.ReferenceAssetIDs, resolvedID))
			request.ProjectStyleResolvedReferenceIDs = append(request.ProjectStyleResolvedReferenceIDs, resolvedID)
			continue
		}
		asset, found, err := workflow.mediaAssets.Get(id)
		if err != nil {
			return fmt.Errorf("读取风格参考图 %q: %w", id, err)
		}
		if !found || asset.TrashedAt != "" || asset.Kind != "image" {
			return fmt.Errorf("风格参考图 %q 不存在、已删除或不是图片", id)
		}
		if asset.ProjectID != "" && asset.ProjectID != request.ProjectID {
			return fmt.Errorf("风格参考图 %q 不属于当前项目", id)
		}
		request.ReferenceAssetIDs = uniqueCompactStrings(append(request.ReferenceAssetIDs, id))
		request.ProjectStyleResolvedReferenceIDs = append(request.ProjectStyleResolvedReferenceIDs, id)
	}
	return nil
}

func applyProjectStyle(prompt string, style *dto.GenerationProjectStyleSelection) string {
	if style == nil || style.Snapshot == nil {
		return prompt
	}
	return strings.TrimSpace(prompt) + "\n\n" + strings.TrimSpace(style.Snapshot.Prompt)
}
