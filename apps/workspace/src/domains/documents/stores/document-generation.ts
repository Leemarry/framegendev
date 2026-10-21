import { create } from "zustand";
import type { GenerationBatchResponse } from "@/domains/generation/api/generation";

export const documentGenerationScope = (projectId: string, documentId: string) =>
	JSON.stringify([projectId, documentId]);

export interface DocumentGenerationSelection {
	checked: string[];
	submitting: boolean;
	uncertain: boolean;
	receipts: GenerationBatchResponse[];
	observedTaskIds: string[];
	error?: string;
}

export const emptyDocumentGenerationSelection: DocumentGenerationSelection = {
	checked: [],
	submitting: false,
	uncertain: false,
	receipts: [],
	observedTaskIds: [],
};

// UI state only: never serialized into Markdown, document JSON or localStorage.
export const useDocumentGenerationStore = create<{
	activeScope: string | null;
	eligible: string[];
	scopes: Record<string, DocumentGenerationSelection>;
	activate: (scope: string | null, eligible?: string[]) => void;
	patch: (scope: string, update: Partial<DocumentGenerationSelection>) => void;
	toggle: (scope: string, sectionId: string) => void;
}>((set) => ({
	activeScope: null,
	eligible: [],
	scopes: {},
	activate: (activeScope, eligible = []) => set({ activeScope, eligible }),
	patch: (scope, update) =>
		set((state) => ({
			scopes: {
				...state.scopes,
				[scope]: { ...(state.scopes[scope] ?? emptyDocumentGenerationSelection), ...update },
			},
		})),
	toggle: (scope, sectionId) =>
		set((state) => {
			const current = state.scopes[scope] ?? emptyDocumentGenerationSelection;
			if (current.submitting || current.uncertain) return state;
			return {
				scopes: {
					...state.scopes,
					[scope]: {
						...current,
						checked: current.checked.includes(sectionId)
							? current.checked.filter((id) => id !== sectionId)
							: [...current.checked, sectionId],
					},
				},
			};
		}),
}));
