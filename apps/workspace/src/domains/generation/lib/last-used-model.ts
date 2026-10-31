import type { GenerationKind } from "@/domains/generation/api/generation";

/**
 * 记住用户上一次真正选过的模型 / 技能包，作为各处选择器的「总默认」。
 *
 * 只存 id，不存整个对象：目录刷新后条目可能消失，读取时再和当前列表对一遍，
 * 匹配不上就回到原来的兜底逻辑，不会把用户卡在一条失效选项上。
 */
export type LastUsedModelPurpose = GenerationKind | "prompt-optimize" | "prompt-pack";

/**
 * 优化模型可以显式选「当前 Agent（Codex）」，它没有 route id。
 * 用这个哨兵值记住，别的入口才知道「上次选的是 Codex」，而不是当成没选过。
 */
export const lastUsedCodexModelId = "codex";

const storageKey = "mediago.generation.last-used-models.v1";

type LastUsedModelMap = Partial<Record<LastUsedModelPurpose, string>>;

const purposes: readonly LastUsedModelPurpose[] = [
	"image",
	"text",
	"video",
	"audio",
	"prompt-optimize",
	"prompt-pack",
];

const isPurpose = (value: string): value is LastUsedModelPurpose =>
	purposes.includes(value as LastUsedModelPurpose);

const readMap = (): LastUsedModelMap => {
	if (typeof window === "undefined") return {};

	try {
		const raw = window.localStorage.getItem(storageKey);
		if (!raw) return {};
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};

		const map: LastUsedModelMap = {};
		for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
			if (!isPurpose(key) || typeof value !== "string") continue;
			const id = value.trim();
			if (id) map[key] = id;
		}
		return map;
	} catch {
		return {};
	}
};

const writeMap = (map: LastUsedModelMap) => {
	if (typeof window === "undefined") return;

	try {
		window.localStorage.setItem(storageKey, JSON.stringify(map));
	} catch {
		// 隐私模式或存储配额满时不阻断选择器，默认值退化成原来的兜底。
	}
};

/** 读取某类用途上一次选过的 route id（可能是 `codex` 哨兵）。 */
export const readLastUsedModelRouteId = (purpose: LastUsedModelPurpose) => readMap()[purpose] ?? "";

/** 记录用户这次选的 route；传空串表示这次没有可记的选择。 */
export const rememberLastUsedModelRouteId = (purpose: LastUsedModelPurpose, routeId: string) => {
	const id = routeId.trim();
	if (!id) return;

	const map = readMap();
	if (map[purpose] === id) return;
	writeMap({ ...map, [purpose]: id });
};

/** 上一次优化提示词时选的技能包；在当前列表里找不到时返回空串。 */
export const defaultPromptPackId = (items: readonly { id: string }[]) => {
	const remembered = readLastUsedModelRouteId("prompt-pack");
	if (!remembered) return "";

	return items.some((item) => item.id === remembered) ? remembered : "";
};

/** 记住这次优化用的技能包，下次打开默认还是它。 */
export const rememberPromptPackId = (id: string) => rememberLastUsedModelRouteId("prompt-pack", id);
