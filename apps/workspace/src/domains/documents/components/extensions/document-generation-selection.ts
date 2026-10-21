import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { normalizeSectionId, sectionIdAnchorNodeName } from "@/domains/documents/lib/sections";
import { useDocumentGenerationStore } from "@/domains/documents/stores/document-generation";

const key = new PluginKey("documentGenerationSelection");

export const createDocumentGenerationSelection = (getScope: () => string) =>
	Extension.create({
		name: "documentGenerationSelection",
		addProseMirrorPlugins() {
			return [
				new Plugin({
					key,
					props: {
						decorations(state) {
							const store = useDocumentGenerationStore.getState();
							const scope = getScope();
							if (store.activeScope !== scope) return DecorationSet.empty;
							const selection = store.scopes[scope];
							const widgets: Decoration[] = [];
							let sectionId = "";
							state.doc.forEach((node, position) => {
								if (node.type.name === sectionIdAnchorNodeName) {
									sectionId = normalizeSectionId(node.attrs.sectionId);
									return;
								}
								if (node.type.name === "heading" && node.attrs.level === 2) {
									const id = sectionId;
									widgets.push(
										Decoration.node(position, position + node.nodeSize, {
											class: "document-generation-heading",
											...(id ? { "data-generation-heading": id } : {}),
										}),
									);
									widgets.push(
										Decoration.widget(
											position + 1,
											() => {
												const input = document.createElement("input");
												input.type = "checkbox";
												input.contentEditable = "false";
												input.className = "document-generation-checkbox";
												input.setAttribute("aria-label", `选择 ${node.textContent}`);
												input.checked = selection?.checked.includes(id) ?? false;
												input.disabled =
													!id ||
													!store.eligible.includes(id) ||
													Boolean(selection?.submitting || selection?.uncertain);
												input.addEventListener("change", () =>
													useDocumentGenerationStore.getState().toggle(scope, id),
												);
												return input;
											},
											{ side: -1, stopEvent: () => true, ignoreSelection: true },
										),
									);
								}
								if (node.textContent.trim() || node.type.name !== "paragraph") sectionId = "";
							});
							return DecorationSet.create(state.doc, widgets);
						},
					},
					view(view) {
						const unsubscribe = useDocumentGenerationStore.subscribe(() => {
							if (!view.isDestroyed)
								view.dispatch(
									view.state.tr
										.setMeta(key, true)
										.setMeta("addToHistory", false)
										.setMeta("preventUpdate", true),
								);
						});
						return { destroy: unsubscribe };
					},
				}),
			];
		},
	});
