export interface PromptLibraryEntry {
	id: string;
	title: string;
	prompt: string;
	description?: string;
	tags: string[];
	/** 来源名称（远程源名或「我的提示词」），用于分组与筛选。 */
	category: string;
	coverUrl?: string;
	referenceImageUrls?: string[];
	sourceId?: string;
	sourceName?: string;
	url?: string;
	lang?: "zh" | "en" | string;
	createdAt?: string;
	/** builtin=内置示例；remote=远程源拉取；custom=用户自建。 */
	origin: "builtin" | "remote" | "custom";
}

export interface PromptSource {
	id: string;
	name: string;
	/** 返回数组（或 {prompts:[...]}）的 JSON 地址，支持 GitHub Raw / 任意 CORS 接口。 */
	url: string;
	homepage?: string;
	enabled: boolean;
	builtin?: boolean;
}

/** 远程 JSON 中可能存在的任意字段，归一化时容错。 */
export type RawPrompt = Record<string, unknown>;

/**
 * 来源类型筛选：内置示例 / 远程源 / 我的，`all` 表示不按来源过滤。
 * 与 `origin` 字段一一对应，是提示词库最外层的划分。
 */
export type PromptLibraryOriginFilter = "all" | "builtin" | "remote" | "custom";

export interface PromptLibraryFilter {
	keyword: string;
	/** 来源类型（内置示例 / 远程源 / 我的），默认 `custom`。 */
	origin: PromptLibraryOriginFilter;
	/** 仅看已收藏；`false` 时收藏与否都显示。 */
	favoriteOnly: boolean;
	/** 内容分类（画面 / 角色 / 视频…），在来源类型内部再细分。 */
	category: string | "all";
	tag: string | "all";
}
