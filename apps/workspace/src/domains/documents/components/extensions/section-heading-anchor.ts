import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import {
	documentSectionHeadingLevel,
	normalizeSectionId,
	sectionIdAnchorNodeName,
} from "@/domains/documents/lib/sections";

/** DOM attribute read by the paragraph-to-image connector overlay. */
export const generationHeadingAttribute = "data-generation-heading";

const headingAnchorPluginKey = new PluginKey<DecorationSet>("sectionHeadingAnchor");

// The section id lives on the hidden anchor node that precedes a heading, but the
// connector overlay measures the heading itself. Copy the id onto the heading so
// both ends of a connection can be matched from the DOM.
const collectHeadingAnchors = (doc: ProseMirrorNode): DecorationSet => {
	const decorations: Decoration[] = [];
	let pendingSectionId: string | null = null;
	doc.descendants((node, pos) => {
		if (node.type.name === sectionIdAnchorNodeName) {
			pendingSectionId = normalizeSectionId(node.attrs?.sectionId) || null;
			return false;
		}
		if (node.type.name === "heading") {
			if (node.attrs?.level === documentSectionHeadingLevel && pendingSectionId) {
				decorations.push(
					Decoration.node(pos, pos + node.nodeSize, {
						[generationHeadingAttribute]: pendingSectionId,
					}),
				);
			}
			pendingSectionId = null;
			return false;
		}
		if (node.isBlock && (node.type.name !== "paragraph" || node.content.size > 0)) {
			pendingSectionId = null;
		}
		return true;
	});
	return DecorationSet.create(doc, decorations);
};

export const SectionHeadingAnchor = Extension.create({
	name: "sectionHeadingAnchor",

	addProseMirrorPlugins() {
		return [
			new Plugin<DecorationSet>({
				key: headingAnchorPluginKey,
				state: {
					init: (_config, { doc }) => collectHeadingAnchors(doc),
					apply: (transaction, previous) =>
						transaction.docChanged ? collectHeadingAnchors(transaction.doc) : previous,
				},
				props: {
					decorations: (state) => headingAnchorPluginKey.getState(state) ?? undefined,
				},
			}),
		];
	},
});
