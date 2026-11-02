import httpClient from "@/shared/lib/http";
import { createPromptPreset } from "@/domains/generation/api/prompt-presets";
import { stylePromptCategory } from "@/domains/generation/lib/prompt-categories";
import { createPromptPack, listPromptPacks } from "@/domains/settings/api/packs";
import { type StyleReverseResult, styleReverseToPromptText } from "../lib/style-reverse";

/**
 * 风格反推的接口封装。
 *
 * 只调用通用的「非持久化文本补全」，不创建生成任务、不写生成历史。
 * 这是独立功能，不向生成工作台借状态。
 */

interface TextCompletionResponse {
	text: string;
}

export interface StyleReverseRequest {
	/**
	 * 已上传素材的 URL 列表，1 到 N 张。多张图会被当作同一批参考，
	 * 要求模型提取共同画风而不是分别描述；相对路径会在发送前补成绝对地址。
	 */
	imageUrls: string[];
	systemInstruction: string;
	routeId?: string;
	model?: string;
	executor?: "codex";
	signal?: AbortSignal;
}

const toAbsoluteUrl = (source: string) => {
	const trimmed = source.trim();
	if (/^(data|https?):/iu.test(trimmed)) return trimmed;
	if (typeof window === "undefined") return trimmed;
	try {
		return new URL(trimmed, window.location.origin).toString();
	} catch {
		return trimmed;
	}
};

export async function reverseStyleFromImage(request: StyleReverseRequest): Promise<string> {
	const referenceUrls = request.imageUrls
		.map((url) => toAbsoluteUrl(url))
		.filter((url) => url.length > 0);
	// 多图时明确说「提共同点」，否则模型会按顺序一张一张夸过去。
	const prompt = [
		referenceUrls.length > 1
			? `这 ${referenceUrls.length} 张图是同一批参考，提取它们的共同画风（不要逐张描述），按系统指令输出 JSON。`
			: "判断这张参考图的画风，按系统指令输出 JSON。",
		"结果供整个项目的角色、场景和道具共用。stylePrompt 和 negative 不要包含人物有无、具体对象、场所、材质清单、构图、景别、视角或固定光源等只适合某类画面的条件。",
		"在 JSON 中额外给出 adaptations 对象，包含 character、scene、prop 三个字符串，分别建议如何将共同风格应用于角色、场景、道具；参考图未覆盖的类别标明是推测，不虚构具体内容。建议与共同风格分开。",
	].join("\n");
	const response = await httpClient.post<TextCompletionResponse>(
		"/generation/text/complete",
		{
			prompt,
			systemInstruction: request.systemInstruction,
			referenceUrls,
			tryImageInput: true,
			...(request.executor ? { executor: request.executor } : {}),
			...(request.routeId ? { routeId: request.routeId } : {}),
			...(request.model ? { model: request.model } : {}),
		},
		{ timeout: 120_000, signal: request.signal },
	);
	return response.data.text;
}

/**
 * 把反推结果存成一条风格条目，之后就能在「优化提示词」里直接选到。
 *
 * 用户条目写入可编辑的本地包，不修改只读内置包。
 */
export async function saveReverseStylePreset(result: StyleReverseResult) {
	const packId = "local.style-reverse";
	const packs = await listPromptPacks();
	const existing = packs.find((pack) => pack.id === packId);
	if (existing && existing.source !== "local")
		throw new Error("风格条目保存位置不可编辑，请检查技能包。");
	if (existing && !existing.enabled) throw new Error("请先在技能包中启用“我的反推风格”。");
	if (!existing) await createPromptPack({ id: packId, name: "我的反推风格" });
	const input = {
		packId,
		name: result.name.trim() || "未命名风格",
		category: stylePromptCategory,
		prompt: styleReverseToPromptText(result),
	};
	return await createPromptPreset({ id: `style-reverse-${crypto.randomUUID()}`, ...input });
}
