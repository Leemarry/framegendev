import { Editor } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it } from "vitest";
import { DataUriImage } from "./data-uri-image";

const createEditor = (content: string) =>
	new Editor({
		extensions: [StarterKit, Image.configure({ allowBase64: true }), DataUriImage, Markdown],
		content,
		contentType: "markdown",
	});

describe("DataUriImage", () => {
	let editor: Editor | null = null;

	afterEach(() => {
		editor?.destroy();
		editor = null;
	});

	it("parses data URI images with alt text and title", () => {
		editor = createEditor('![角色图](data:image/png;base64,AAAA "主视图")');
		const image = editor.getJSON().content?.find((node) => node.type === "image");

		expect(image?.attrs).toMatchObject({
			alt: "角色图",
			src: "data:image/png;base64,AAAA",
			title: "主视图",
		});
		expect(editor.getMarkdown()).toContain('![角色图](data:image/png;base64,AAAA "主视图")');
	});

	it("keeps text blocks around a data URI image", () => {
		editor = createEditor("段前\n\n![](data:image/png;base64,AAAA)\n\n段后");
		const content = editor.getJSON().content ?? [];

		expect(content.map((node) => node.type)).toEqual(["paragraph", "image", "paragraph"]);
		expect(editor.getText()).toContain("段前");
		expect(editor.getText()).toContain("段后");
	});

	it("parses a multi-megabyte embedded image without exhausting marked", () => {
		const src = `data:image/png;base64,${"A".repeat(8_600_000)}`;
		editor = createEditor(`段前\n\n![](${src})\n\n段后`);
		const content = editor.getJSON().content ?? [];

		expect(content.map((node) => node.type)).toEqual(["paragraph", "image", "paragraph"]);
		expect(content[1]?.attrs?.src).toBe(src);
		expect(editor.getText()).toContain("段后");
	});
});
