import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { immer } from "zustand/middleware/immer";

/**
 * 空编辑器的 HTML 不是空串：TipTap 会给出 `<p></p>`、`<p><br></p>` 这类壳。
 * 只看 `trim()` 会把它们当成「有内容」，于是本地永远留一条空草稿。
 *
 * 但也不能把所有标签都剥掉再判空——只插了一个引用/技能 chip 时正文是空的，
 * 那个 chip 却是用户真实放置的内容，必须留下。
 */
const blankComposerHtmlPattern = /^(?:<p(?:\s[^>]*)?>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>\s*)*$/i;

export const isBlankComposerHtml = (html: string): boolean => {
	const trimmed = html.trim();
	return !trimmed || blankComposerHtmlPattern.test(trimmed);
};

/**
 * 按会话保存输入框草稿。
 *
 * 为什么必须有：待确认处理要切到别的项目的会话去，切换会让聊天组件重挂，
 * 而输入框里没发出去的字本来只活在组件内存里——切走就没了。用户的第一原则是
 * 「代码可以改，数据不能丢」，没发出去的话也是数据。
 *
 * 为什么按会话分而不是就留一份：不隔离的话，你在 B 项目打的字会带进 A 项目的
 * 输入框，一按回车就发错地方。这也是拒绝「只保证不丢、不隔离」那种做法的原因。
 */
interface ComposerDraftState {
	draftsBySession: Record<string, string>;
	/** 写入草稿；内容为空则直接删掉，避免持久化里堆一堆空串。 */
	setDraft: (key: string, content: string) => void;
	clearDraft: (key: string) => void;
}

const composerDraftStoreKey = "agent-composer-drafts.v1";

/**
 * 会话草稿的键。
 *
 * 没有会话 id 时仍然按项目分开（`<projectId>:draft`），这样连第一句话都还没
 * 发出去的新对话也不会把草稿串到别的项目。
 */
export const composerDraftKey = (projectId?: string | null, sessionId?: string | null): string =>
	`${projectId?.trim() || "global"}:${sessionId?.trim() || "draft"}`;

export const useComposerDraftStore = create<ComposerDraftState>()(
	persist(
		immer((set) => ({
			draftsBySession: {},
			setDraft: (key, content) =>
				set((state) => {
					const trimmedKey = key.trim();
					if (!trimmedKey) return;
					if (!isBlankComposerHtml(content)) {
						state.draftsBySession[trimmedKey] = content;
					} else {
						delete state.draftsBySession[trimmedKey];
					}
				}),
			clearDraft: (key) =>
				set((state) => {
					delete state.draftsBySession[key.trim()];
				}),
		})),
		{
			name: composerDraftStoreKey,
			storage: createJSONStorage(() => localStorage),
			version: 1,
			partialize: (state) => ({ draftsBySession: state.draftsBySession }),
			merge: (persisted, current) => {
				const state = (persisted as Partial<ComposerDraftState> | undefined) ?? {};
				const drafts = state.draftsBySession;
				// 坏数据不能让输入框崩掉：只留字符串值。
				const safeDrafts: Record<string, string> = {};
				if (drafts && typeof drafts === "object") {
					for (const [key, value] of Object.entries(drafts)) {
						if (typeof value === "string") safeDrafts[key] = value;
					}
				}
				return { ...current, draftsBySession: safeDrafts };
			},
		},
	),
);
