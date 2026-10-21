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

it("toggles both widget and external selection without changing Markdown, undo history or autosave", () => {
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
	const inputs = editor.view.dom.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
	expect(inputs).toHaveLength(2);
	expect(inputs[1].disabled).toBe(true);
	expect(inputs[0].disabled).toBe(false);
	inputs[0].click();
	expect(useDocumentGenerationStore.getState().scopes.scope.checked).toEqual(["section_a"]);
	expect(editor.view.dom.querySelector<HTMLInputElement>("input")?.checked).toBe(true);
	useDocumentGenerationStore.getState().patch("scope", { checked: [] });
	expect(editor.view.dom.querySelector<HTMLInputElement>("input")?.checked).toBe(false);
	expect(editor.getMarkdown()).toBe(original);
	expect(editor.getJSON()).toEqual(json);
	expect(editor.can().undo()).toBe(false);
	expect(onUpdate).not.toHaveBeenCalled();
	useDocumentGenerationStore.getState().activate("other", ["section_a"]);
	expect(editor.view.dom.querySelector("input")).toBeNull();
	editor.destroy();
	expect(() => useDocumentGenerationStore.getState().activate(null)).not.toThrow();
});
