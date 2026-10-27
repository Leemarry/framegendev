import { expect, it } from "vitest";
import type { MarkdownDocument } from "@/domains/documents/stores";
import type { WorkspaceDocumentResource } from "@/domains/workspace/api/workspace";
import { documentGenerationPreflight } from "./document-generation-preflight";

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
it("detects image-only changes even when prompt cleanup hides them", () => {
	const documentMarkdown = `${resource.markdown}\n![参考图](image-a.png)`;
	const resourceMarkdown = `${resource.markdown}\n![参考图](image-b.png)`;
	expect(
		documentGenerationPreflight(
			{ ...document, content: `<!-- section-id: section_a -->\n${documentMarkdown}` },
			[{ ...resource, markdown: resourceMarkdown }],
		).get("section_a"),
	).toContain("不一致");
});

it("allows an H2 entity with H3 variants, while still blocking dirty documents, conflicts and stale resource snapshots", () => {
	const markdown = `${resource.markdown}\n### 正面\n正面描述`;
	expect(
		documentGenerationPreflight(
			{ ...document, content: `<!-- section-id: section_a -->\n${markdown}` },
			[{ ...resource, markdown }],
		).get("section_a"),
	).toBe("");
	expect(
		documentGenerationPreflight({ ...document, isDirty: true }, [resource]).get("section_a"),
	).toContain("保存");
	expect(
		documentGenerationPreflight({ ...document, saveConflict: { server: null } }, [resource]).get(
			"section_a",
		),
	).toContain("冲突");
	expect(
		documentGenerationPreflight(document, [{ ...resource, markdown: "## 钱袋\n别的材质" }]).get(
			"section_a",
		),
	).toContain("不一致");
});
