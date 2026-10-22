import { beforeEach, describe, expect, it } from "vitest";
import { composerDraftKey, useComposerDraftStore } from "./composer-drafts";

/**
 * 草稿必须按会话隔离：不隔离的话，在 B 项目打的字会带进 A 项目的输入框，
 * 一按回车就发错地方。
 */
describe("composer drafts", () => {
	beforeEach(() => {
		useComposerDraftStore.setState({ draftsBySession: {} });
	});

	it("keys drafts by project and session", () => {
		expect(composerDraftKey("project-a", "session-1")).toBe("project-a:session-1");
		// 还没发过消息的新对话也要按项目分开，不能共用一个槽位。
		expect(composerDraftKey("project-a", null)).toBe("project-a:draft");
		expect(composerDraftKey(null, null)).toBe("global:draft");
	});

	it("keeps each session's draft separate", () => {
		const store = useComposerDraftStore.getState();
		store.setDraft("project-a:session-1", "<p>写第一集的钩子</p>");
		store.setDraft("project-b:session-2", "<p>角色参考图要冷调</p>");

		const drafts = useComposerDraftStore.getState().draftsBySession;
		expect(drafts["project-a:session-1"]).toBe("<p>写第一集的钩子</p>");
		expect(drafts["project-b:session-2"]).toBe("<p>角色参考图要冷调</p>");
	});

	it("drops the draft once it is empty or cleared", () => {
		const store = useComposerDraftStore.getState();
		store.setDraft("project-a:session-1", "<p>草稿</p>");
		expect(useComposerDraftStore.getState().draftsBySession["project-a:session-1"]).toBeTruthy();

		// 用户把输入框清空，持久化里不该留一个空壳。TipTap 的空内容不是空串。
		useComposerDraftStore.getState().setDraft("project-a:session-1", "<p></p>");
		expect(useComposerDraftStore.getState().draftsBySession["project-a:session-1"]).toBeUndefined();

		// 发出去之后显式清掉。
		useComposerDraftStore.getState().setDraft("project-b:session-2", "<p>要发的</p>");
		useComposerDraftStore.getState().clearDraft("project-b:session-2");
		expect(useComposerDraftStore.getState().draftsBySession["project-b:session-2"]).toBeUndefined();
	});

	// 只拖了一个引用/技能 chip、正文还空着时，那个 chip 是用户真实放置的内容，
	// 不能因为「没文字」就把草稿删掉。
	it("keeps a draft that only holds a reference chip", () => {
		useComposerDraftStore
			.getState()
			.setDraft("project-a:session-1", '<p><span data-mention-id="doc-1">角色册</span></p>');

		expect(useComposerDraftStore.getState().draftsBySession["project-a:session-1"]).toContain(
			"data-mention-id",
		);
	});
});
