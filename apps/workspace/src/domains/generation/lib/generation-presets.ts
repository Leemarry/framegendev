import type { GenerationSettingsKind } from "@/domains/generation/components/generationSettingsValue";

/** 一条“生成预设”只保存模型路由和参数，不保存提示词/参考素材。 */
export interface GenerationPreset {
	id: string;
	name: string;
	routeId: string;
	params: Record<string, unknown>;
	createdAt: string;
}

const storageKey = (kind: GenerationSettingsKind) => `mediago.generation-presets.${kind}`;

const isPreset = (value: unknown): value is GenerationPreset => {
	if (typeof value !== "object" || value === null) return false;
	const item = value as Record<string, unknown>;
	return (
		typeof item.id === "string" &&
		typeof item.name === "string" &&
		typeof item.routeId === "string" &&
		typeof item.params === "object" &&
		item.params !== null
	);
};

/** 读取指定生成类型的预设；坏数据保留原样并报错，不静默覆盖。 */
export function readGenerationPresets(kind: GenerationSettingsKind): GenerationPreset[] {
	if (typeof window === "undefined") return [];
	const raw = window.localStorage.getItem(storageKey(kind));
	if (!raw) return [];
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) throw new Error("preset storage is not an array");
		return parsed.filter(isPreset);
	} catch (error) {
		console.error("生成预设读取失败，已忽略本次数据", error);
		return [];
	}
}

function writeGenerationPresets(kind: GenerationSettingsKind, presets: GenerationPreset[]) {
	window.localStorage.setItem(storageKey(kind), JSON.stringify(presets));
}

/** 新增或覆盖同名预设，最多保留 20 条。 */
export function saveGenerationPreset(
	kind: GenerationSettingsKind,
	name: string,
	routeId: string,
	params: Record<string, unknown>,
) {
	const trimmed = name.trim();
	if (!trimmed) throw new Error("预设名称不能为空");
	if (!routeId) throw new Error("当前没有可保存的模型");
	const presets = readGenerationPresets(kind);
	const next: GenerationPreset = {
		id: presets.find((preset) => preset.name === trimmed)?.id ?? crypto.randomUUID(),
		name: trimmed,
		routeId,
		params: { ...params },
		createdAt: new Date().toISOString(),
	};
	const updated = [next, ...presets.filter((preset) => preset.name !== trimmed)].slice(0, 20);
	writeGenerationPresets(kind, updated);
	return updated;
}

export function deleteGenerationPreset(kind: GenerationSettingsKind, id: string) {
	const updated = readGenerationPresets(kind).filter((preset) => preset.id !== id);
	writeGenerationPresets(kind, updated);
	return updated;
}
