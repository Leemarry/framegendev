import { describe, expect, it } from "vitest";
import type { AgentAttentionItem, AgentAttentionKind } from "@/api/types/agent";
import {
	attentionKindHints,
	attentionKindLabels,
	attentionTargetID,
	formatAttentionAge,
	groupAttentionByProject,
} from "./attention";

const item = (patch: Partial<AgentAttentionItem> = {}): AgentAttentionItem => ({
	id: "generation_plan:sel-1",
	kind: "generation_plan",
	projectId: "project-a",
	projectName: "雨夜木屋",
	title: "生成 2 张参考图",
	itemCount: 2,
	createdAt: "2026-10-22T04:00:00Z",
	...patch,
});

const allKinds: AgentAttentionKind[] = [
	"generation_plan",
	"selection",
	"permission_request",
	"document_tool_approval",
];

describe("agent attention helpers", () => {
	it("labels and explains every kind", () => {
		for (const kind of allKinds) {
			expect(attentionKindLabels[kind]).toBeTruthy();
			expect(attentionKindHints[kind]).toBeTruthy();
		}
	});

	it("recovers the underlying record id from the namespaced id", () => {
		expect(attentionTargetID(item())).toBe("sel-1");
		expect(
			attentionTargetID(
				item({ id: "document_tool_approval:appr-9", kind: "document_tool_approval" }),
			),
		).toBe("appr-9");
		// 没有前缀时原样返回，避免把合法 id 削掉。
		expect(attentionTargetID(item({ id: "bare-id" }))).toBe("bare-id");
	});

	it("groups items by project, keeping the incoming order", () => {
		const groups = groupAttentionByProject([
			item(),
			item({
				id: "permission_request:req-1",
				kind: "permission_request",
				projectId: "project-b",
				projectName: "旧城故事",
			}),
			item({ id: "generation_plan:sel-2" }),
		]);

		expect(groups.map((group) => group.projectId)).toEqual(["project-a", "project-b"]);
		expect(groups[0].projectName).toBe("雨夜木屋");
		expect(groups[0].items).toHaveLength(2);
		expect(groups[1].items).toHaveLength(1);
	});

	it("describes how long an item has been waiting", () => {
		const now = Date.parse("2026-10-22T04:00:30Z");
		expect(formatAttentionAge("2026-10-22T04:00:20Z", now)).toBe("刚刚");
		expect(formatAttentionAge("2026-10-22T03:57:00Z", now)).toBe("3 分钟前");
		expect(formatAttentionAge("2026-10-22T01:00:00Z", now)).toBe("3 小时前");
		expect(formatAttentionAge("2026-10-20T04:00:00Z", now)).toBe("2 天前");
		// 时间戳读不出来时不显示噪声，交给调用方决定隐藏。
		expect(formatAttentionAge("not-a-date", now)).toBe("");
	});
});
