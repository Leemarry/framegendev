/** 预设 payload 的版本号；以后表单加字段时递增，读取仍保持向后兼容。 */
export const generationPresetPayloadVersion = 1;

/**
 * 预设内容：整张生成设置表单的快照。
 * 未识别的字段会被原样保留，读取时缺失的字段回落到表单默认值。
 */
export interface GenerationPresetPayload {
	version?: number;
	familyId?: string;
	params?: Record<string, unknown>;
	promptOptimization?: {
		enabled?: boolean;
		itemId?: string;
		referenceName?: string;
		referencePrompt?: string;
		routeId?: string;
	};
	promptSupplement?: {
		enabled?: boolean;
		itemIds?: string[];
		text?: string;
	};
	routeId?: string;
	versionId?: string;
	[key: string]: unknown;
}

/** 应用预设时回填到表单的字段。 */
export interface GenerationPresetRestore {
	params: Record<string, unknown>;
	promptOptimization: {
		enabled: boolean;
		itemId: string | null;
		routeId: string;
		referenceName?: string;
		referencePrompt?: string;
	};
	promptSupplement: { enabled: boolean; itemIds: string[]; text?: string };
	routeId: string;
}

/** 预设弹窗展示用的一行。 */
export interface GenerationPresetView {
	available: boolean;
	id: string;
	name: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const readString = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** 把预设 payload 解析成可回填表单的字段；缺失或类型不对的字段使用默认值。 */
export function generationPresetRestoreFromPayload(
	payload: GenerationPresetPayload,
): GenerationPresetRestore {
	const promptOptimization = isRecord(payload.promptOptimization) ? payload.promptOptimization : {};
	const promptSupplement = isRecord(payload.promptSupplement) ? payload.promptSupplement : {};
	const itemIds = Array.isArray(promptSupplement.itemIds)
		? promptSupplement.itemIds.filter((id): id is string => typeof id === "string" && id !== "")
		: [];
	return {
		params: isRecord(payload.params) ? { ...payload.params } : {},
		promptOptimization: {
			enabled: promptOptimization.enabled === true,
			itemId: readString(promptOptimization.itemId) || null,
			...(readString(promptOptimization.referenceName)
				? { referenceName: readString(promptOptimization.referenceName) }
				: {}),
			...(readString(promptOptimization.referencePrompt)
				? { referencePrompt: readString(promptOptimization.referencePrompt) }
				: {}),
			routeId: readString(promptOptimization.routeId),
		},
		promptSupplement: {
			enabled: promptSupplement.enabled === true,
			itemIds,
			...(typeof promptSupplement.text === "string" && promptSupplement.text
				? { text: promptSupplement.text }
				: {}),
		},
		routeId: readString(payload.routeId),
	};
}

/** 预设名称校验；保存时按同名覆盖处理。 */
export function normalizeGenerationPresetName(name: string) {
	const trimmed = name.trim();
	if (!trimmed) throw new Error("预设名称不能为空");
	if (trimmed.length > 100) throw new Error("预设名称不能超过 100 个字符");
	return trimmed;
}
