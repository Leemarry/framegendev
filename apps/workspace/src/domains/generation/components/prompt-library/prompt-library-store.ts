import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { DEFAULT_PROMPT_SOURCES } from "./default-sources";
import type { PromptLibraryEntry, PromptSource } from "./types";

interface PromptLibraryStore {
	sources: PromptSource[];
	customPrompts: PromptLibraryEntry[];
	favorites: string[];
	addSource: (name: string, url: string, homepage?: string) => void;
	updateSource: (id: string, patch: Partial<Omit<PromptSource, "id">>) => void;
	removeSource: (id: string) => void;
	toggleSourceEnabled: (id: string) => void;
	addCustomPrompt: (input: {
		title: string;
		prompt: string;
		tags?: string[];
		category?: string;
		/** 画风参考图（素材库图片的相对/绝对地址），列表封面与详情都用它。 */
		coverUrl?: string;
	}) => string;
	updateCustomPrompt: (
		id: string,
		patch: Partial<Pick<PromptLibraryEntry, "title" | "prompt" | "tags" | "category" | "coverUrl">>,
	) => void;
	removeCustomPrompt: (id: string) => void;
	toggleFavorite: (id: string) => void;
	isFavorite: (id: string) => boolean;
}

export const usePromptLibraryStore = create<PromptLibraryStore>()(
	persist(
		(set, get) => ({
			// 首次使用即内置 7 个与参考项目一致的远程源，避免「只有一个链接」。
			sources: DEFAULT_PROMPT_SOURCES,
			customPrompts: [],
			favorites: [],

			addSource: (name, url, homepage) =>
				set((state) => ({
					sources: [
						...state.sources,
						{
							id: `user-${Date.now()}`,
							name: name.trim() || "未命名源",
							url: url.trim(),
							homepage: homepage?.trim() || undefined,
							enabled: true,
						},
					],
				})),

			updateSource: (id, patch) =>
				set((state) => ({
					sources: state.sources.map((source) =>
						source.id === id ? { ...source, ...patch } : source,
					),
				})),

			removeSource: (id) =>
				set((state) => ({ sources: state.sources.filter((source) => source.id !== id) })),

			toggleSourceEnabled: (id) =>
				set((state) => ({
					sources: state.sources.map((source) =>
						source.id === id ? { ...source, enabled: !source.enabled } : source,
					),
				})),

			addCustomPrompt: (input) => {
				// 返回 id：调用方（新建弹窗）要立刻切到「我的」并选中这条，
				// 否则新条目会淹没在远程源里找不到。
				const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
				const entry: PromptLibraryEntry = {
					id,
					title: input.title.trim() || "未命名提示词",
					prompt: input.prompt.trim(),
					tags: input.tags ?? [],
					category: input.category?.trim() || "未分类",
					coverUrl: input.coverUrl?.trim() || undefined,
					sourceName: "我的",
					origin: "custom",
				};
				set((state) => ({ customPrompts: [entry, ...state.customPrompts] }));
				return id;
			},

			updateCustomPrompt: (id, patch) =>
				set((state) => ({
					customPrompts: state.customPrompts.map((entry) => {
						if (entry.id !== id) return entry;
						const next = { ...entry, ...patch };
						// 只有调用方显式传了 coverUrl 才动它，空串表示「清掉封面」。
						if ("coverUrl" in patch) next.coverUrl = patch.coverUrl?.trim() || undefined;
						return next;
					}),
				})),

			removeCustomPrompt: (id) =>
				set((state) => ({
					customPrompts: state.customPrompts.filter((entry) => entry.id !== id),
					favorites: state.favorites.filter((fav) => fav !== id),
				})),

			toggleFavorite: (id) =>
				set((state) => ({
					favorites: state.favorites.includes(id)
						? state.favorites.filter((fav) => fav !== id)
						: [...state.favorites, id],
				})),

			isFavorite: (id) => get().favorites.includes(id),
		}),
		{
			name: "framegen:prompt-library",
			storage: createJSONStorage(() => localStorage),
			version: 2,
			// v2：从「空源列表」升级为内置 7 个远程源；已存过源的用户不覆盖。
			migrate: (persisted) => {
				const state = persisted as Partial<PromptLibraryStore> | undefined;
				if (!state?.sources || state.sources.length === 0) {
					return {
						...state,
						sources: DEFAULT_PROMPT_SOURCES,
						customPrompts: state?.customPrompts ?? [],
						favorites: state?.favorites ?? [],
					} as PromptLibraryStore;
				}
				return state as PromptLibraryStore;
			},
			partialize: (state) => ({
				sources: state.sources,
				customPrompts: state.customPrompts,
				favorites: state.favorites,
			}),
		},
	),
);
