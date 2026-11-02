import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_PROMPT_SOURCES } from "./default-sources";
import { usePromptLibraryStore } from "./prompt-library-store";

const reset = () => {
	usePromptLibraryStore.setState({
		sources: DEFAULT_PROMPT_SOURCES,
		customPrompts: [],
		favorites: [],
	});
};

describe("prompt-library store", () => {
	beforeEach(reset);

	it("addCustomPrompt 返回新条目的 id，并把它排在最前", () => {
		const { addCustomPrompt } = usePromptLibraryStore.getState();
		const first = addCustomPrompt({ title: "空镜", prompt: "山谷晨雾" });
		const second = addCustomPrompt({ title: "人像", prompt: "窗光侧脸" });

		const { customPrompts } = usePromptLibraryStore.getState();
		expect(customPrompts.map((entry) => entry.id)).toEqual([second, first]);
		expect(customPrompts[0]).toMatchObject({
			title: "人像",
			prompt: "窗光侧脸",
			category: "未分类",
			origin: "custom",
		});
	});

	it("addCustomPrompt 保留画风封面图", () => {
		const { addCustomPrompt } = usePromptLibraryStore.getState();
		const id = addCustomPrompt({
			title: "赛博",
			prompt: "霓虹街道",
			coverUrl: "/media-assets/abc/content",
		});

		const entry = usePromptLibraryStore.getState().customPrompts.find((item) => item.id === id);
		expect(entry?.coverUrl).toBe("/media-assets/abc/content");
	});

	it("updateCustomPrompt 只改传入的字段，不传 coverUrl 时保留原图", () => {
		const { addCustomPrompt, updateCustomPrompt } = usePromptLibraryStore.getState();
		const id = addCustomPrompt({ title: "标题", prompt: "原文", coverUrl: "/a.png" });

		updateCustomPrompt(id, { prompt: "改后的正文" });

		const entry = usePromptLibraryStore.getState().customPrompts.find((item) => item.id === id);
		expect(entry).toMatchObject({ title: "标题", prompt: "改后的正文", coverUrl: "/a.png" });
	});

	it("updateCustomPrompt 传空 coverUrl 时清掉封面", () => {
		const { addCustomPrompt, updateCustomPrompt } = usePromptLibraryStore.getState();
		const id = addCustomPrompt({ title: "标题", prompt: "原文", coverUrl: "/a.png" });

		updateCustomPrompt(id, { coverUrl: "" });

		const entry = usePromptLibraryStore.getState().customPrompts.find((item) => item.id === id);
		expect(entry?.coverUrl).toBeUndefined();
	});

	it("removeCustomPrompt 同时清掉它的收藏记录", () => {
		const { addCustomPrompt, toggleFavorite, removeCustomPrompt } =
			usePromptLibraryStore.getState();
		const id = addCustomPrompt({ title: "临时", prompt: "内容" });
		toggleFavorite(id);

		removeCustomPrompt(id);

		expect(usePromptLibraryStore.getState().favorites).not.toContain(id);
	});

	it("toggleFavorite 切换收藏并实时反映到 favorites", () => {
		const { addCustomPrompt, toggleFavorite } = usePromptLibraryStore.getState();
		const id = addCustomPrompt({ title: "收藏项", prompt: "内容" });

		toggleFavorite(id);
		expect(usePromptLibraryStore.getState().favorites).toContain(id);

		toggleFavorite(id);
		expect(usePromptLibraryStore.getState().favorites).not.toContain(id);
	});
});
