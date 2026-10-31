import { Editor } from "@tiptap/core";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, expect, it, vi } from "vitest";
import { useDocumentGenerationStore } from "@/domains/documents/stores/document-generation";
import { SectionIdAnchor } from "./section-id-anchor";
import { createDocumentGenerationSelection } from "./document-generation-selection";

afterEach(() =>
	useDocumentGenerationStore.setState({ activeScope: null, eligible: [], scopes: {} }),
);

it("keeps heading anchors without inserting selection widgets or changing document content", () => {
	const onUpdate = vi.fn();
	const editor = new Editor({
		extensions: [
			StarterKit.configure({ trailingNode: false }),
			SectionIdAnchor,
			Markdown,
			createDocumentGenerationSelection(() => "scope"),
		],
		content: "<!-- section-id: section_a -->\n## 青璃\n\n红衣剑客\n\n## 未标识实体\n\n正文",
		contentType: "markdown",
		onUpdate,
	});
	document.body.append(editor.view.dom);
	const original = editor.getMarkdown();
	const json = editor.getJSON();
	useDocumentGenerationStore.getState().activate("scope", ["section_a"]);
	expect(editor.view.dom.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
	expect(editor.view.dom.querySelector('[data-generation-heading="section_a"]')).not.toBeNull();
	useDocumentGenerationStore.getState().toggle("scope", "section_a");
	expect(useDocumentGenerationStore.getState().scopes.scope.checked).toEqual(["section_a"]);
	useDocumentGenerationStore.getState().patch("scope", { checked: [] });
	expect(editor.getMarkdown()).toBe(original);
	expect(editor.getJSON()).toEqual(json);
	expect(editor.can().undo()).toBe(false);
	expect(onUpdate).not.toHaveBeenCalled();
	useDocumentGenerationStore.getState().activate("other", ["section_a"]);
	expect(editor.view.dom.querySelector("input")).toBeNull();
	editor.destroy();
	expect(() => useDocumentGenerationStore.getState().activate(null)).not.toThrow();
});
