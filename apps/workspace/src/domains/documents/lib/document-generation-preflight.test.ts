import { expect, it } from "vitest";
import type { MarkdownDocument } from "@/domains/documents/stores";
import type { WorkspaceDocumentResource } from "@/domains/workspace/api/workspace";
import {
	documentGenerationPreflight,
	documentResourceDrift,
} from "./document-generation-preflight";

const resource: WorkspaceDocumentResource = {
	id: "prop:d:section_a",
	documentId: "d",
	documentTitle: "道具册",
	blockId: "section_a",
	sectionId: "section_a",
	title: "钱袋",
	headingLevel: 2,
	headingOccurrence: 1,
	markdown: "## 钱袋\n皮革钱袋",
	canGenerate: true,
	generatedImageCount: 0,
	type: "prop",
	sourceCategory: "prop",
};
const document: MarkdownDocument = {
	id: "d",
	title: "道具册",
	category: "prop",
	content: `<!-- section-id: section_a -->\n${resource.markdown}`,
	parentId: null,
	sortOrder: 0,
	version: 1,
	updatedAt: "",
	isDirty: false,
	comments: [],
	workbenchDraft: null,
};

it("accepts saved substantive H2 resources with one stable anchor", () => {
	expect(documentGenerationPreflight(document, [resource]).get("section_a")).toBe("");
});
it.each([
	["## 钱袋\n皮革钱袋", "稳定标识"],
	[`${document.content}\n<!-- section-id: section_a -->\n## 钱袋二\n正文`, "稳定标识"],
	[
		`${document.content}\n${Array.from({ length: 50 }, (_, i) => `## 实体${i}\n正文`).join("\n")}`,
		"50",
	],
])("blocks unsafe identity or book size without modifying content", (content, message) => {
	const value = { ...document, content };
	expect(documentGenerationPreflight(value, [resource]).get("section_a")).toContain(message);
	expect(value.content).toBe(content);
});
it.each([
	"## 钱袋",
	"## 钱袋\n![图](image.png)",
	"## 钱袋\n<!-- 注释 -->",
	"## 钱袋\n&nbsp;",
	"## 钱袋\n<p><br /></p>",
])("rejects title/image/comment-only body: %s", (markdown) => {
	expect(
		documentGenerationPreflight(
			{ ...document, content: `<!-- section-id: section_a -->\n${markdown}` },
			[{ ...resource, markdown }],
		).get("section_a"),
	).toContain("补充");
});
it("detects image-only drift even when prompt cleanup hides it", () => {
	const documentMarkdown = `${resource.markdown}\n![参考图](image-a.png)`;
	const resourceMarkdown = `${resource.markdown}\n![参考图](image-b.png)`;
	expect(
		documentResourceDrift(
			{ ...document, content: `<!-- section-id: section_a -->\n${documentMarkdown}` },
			[{ ...resource, markdown: resourceMarkdown }],
		).get("section_a"),
	).toContain("不一致");
});

it("never surfaces snapshot drift on the card, only structural reasons", () => {
	const markdown = `${resource.markdown}\n### 正面\n正面描述`;
	expect(
		documentGenerationPreflight(
			{ ...document, content: `<!-- section-id: section_a -->\n${markdown}` },
			[{ ...resource, markdown }],
		).get("section_a"),
	).toBe("");
	// 资源列表是保存后才异步刷新的投影，正文比它新是常态。卡片上不能因此报警，
	// 否则每敲一个字都会多出一行黄字再收回，右侧整列上下跳。
	expect(
		documentGenerationPreflight({ ...document, isDirty: true }, [resource]).get("section_a"),
	).toBe("");
	expect(
		documentGenerationPreflight(document, [{ ...resource, markdown: "## 钱袋\n别的材质" }]).get(
			"section_a",
		),
	).toBe("");
	expect(
		documentGenerationPreflight({ ...document, saveConflict: { server: null } }, [resource]).get(
			"section_a",
		),
	).toContain("冲突");
});

it("reports the drift where it is actionable: right before submitting", () => {
	expect(
		documentResourceDrift(document, [{ ...resource, markdown: "## 钱袋\n别的材质" }]).get(
			"section_a",
		),
	).toContain("不一致");
	expect(documentResourceDrift(document, [resource]).size).toBe(0);
});
