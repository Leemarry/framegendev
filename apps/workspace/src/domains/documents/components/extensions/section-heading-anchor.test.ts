import { Editor } from "@tiptap/core";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { describe, expect, it } from "vitest";
import { SectionHeadingAnchor } from "./section-heading-anchor";
import { SectionIdAnchor } from "./section-id-anchor";

const createEditor = (content: string) => {
	const editor = new Editor({
		extensions: [
			StarterKit,
			SectionIdAnchor,
			SectionHeadingAnchor,
			Markdown.configure({
				indentation: {
					style: "space",
					size: 2,
				},
			}),
		],
		content: "",
	});
	editor.commands.setContent(content, { contentType: "markdown" });
	return editor;
};

describe("SectionHeadingAnchor", () => {
	it("copies the section id from the anchor onto the heading that follows it", () => {
		const editor = createEditor("<!-- section-id: section_abc -->\n## 宋明珠\n\n31 岁");

		expect(editor.view.dom.innerHTML).toContain('data-generation-heading="section_abc"');
	});

	it("leaves headings without an anchor untouched", () => {
		const editor = createEditor("## 没有锚点\n\n正文");

		expect(editor.view.dom.innerHTML).not.toContain("data-generation-heading");
	});

	it("keeps each heading bound to its own section id", () => {
		const editor = createEditor(
			"<!-- section-id: section_a -->\n## 甲\n\n正文\n\n<!-- section-id: section_b -->\n## 乙\n\n正文",
		);

		const html = editor.view.dom.innerHTML;
		expect(html).toContain('data-generation-heading="section_a"');
		expect(html).toContain('data-generation-heading="section_b"');
	});

	it("drops the binding when another block separates the anchor from the heading", () => {
		const editor = createEditor("<!-- section-id: section_abc -->\n\n正文段落\n\n## 宋明珠");

		expect(editor.view.dom.innerHTML).not.toContain("data-generation-heading");
	});
});
