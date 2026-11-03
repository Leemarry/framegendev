import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { updateWorkspaceDocumentRecord } from "@/domains/workspace/api/workspace";
import {
	registerEditor,
	type MarkdownHybridEditorHandle,
} from "@/domains/documents/lib/editor-registry";
import { resetDocumentSaveQueueForTests } from "@/domains/documents/stores/document-save-queue";
import { useDocumentsStore } from "@/domains/documents/stores";
import type { MarkdownDocument } from "@/domains/documents/stores";
import { toast } from "@/shared/lib/toast";
import { DocumentSaveShortcut } from "./DocumentSaveShortcut";

vi.mock("@/domains/workspace/api/workspace", () => ({
	createWorkspaceDocument: vi.fn(),
	createWorkspaceEventSource: vi.fn(),
	createWorkspaceFolder: vi.fn(),
	deleteWorkspaceFolder: vi.fn(),
	deleteWorkspaceDocumentRecord: vi.fn(),
	getWorkspaceDocuments: vi.fn(),
	getWorkspaceFolders: vi.fn(),
	getWorkspaceState: vi.fn(),
	updateWorkspaceFolder: vi.fn(),
	updateWorkspaceDocumentSectionMention: vi.fn(),
	updateWorkspaceDocumentRecord: vi.fn(),
	updateWorkspaceState: vi.fn(),
	workspaceDocumentsChangedEventType: "workspace.documents.changed",
	workspaceStateKey: (projectId?: string | null) =>
		projectId ? `/workspace/state?projectId=${projectId}` : "/workspace/state",
}));

vi.mock("@/domains/workspace/api/project-assets", () => ({
	updateProjectAsset: vi.fn(),
}));

vi.mock("@/shared/lib/toast", () => ({
	toast: { error: vi.fn(), info: vi.fn(), loading: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));

const makeDocument = (id: string, overrides: Partial<MarkdownDocument> = {}): MarkdownDocument => ({
	id,
	title: id,
	content: `# ${id}\n`,
	category: "screenplay",
	parentId: null,
	sortOrder: 0,
	version: 1,
	updatedAt: "2026-11-02T00:00:00.000Z",
	isDirty: false,
	comments: [],
	workbenchDraft: null,
	...overrides,
});

const fakeHandle = (flushPendingChange: () => void) =>
	({
		documentId: "doc-a",
		applyBlockDelta: () => false,
		commitBlockDelta: () => false,
		flushPendingChange,
		hasPendingBlockDelta: () => false,
		selectTextMatch: () => 0,
		setSelection: () => false,
	}) satisfies MarkdownHybridEditorHandle;

const pressSaveShortcut = (modifier: "ctrl" | "meta" = "ctrl") => {
	const event = new KeyboardEvent("keydown", {
		bubbles: true,
		cancelable: true,
		key: "s",
		ctrlKey: modifier === "ctrl",
		metaKey: modifier === "meta",
	});
	act(() => {
		window.dispatchEvent(event);
	});
	return event;
};

describe("DocumentSaveShortcut", () => {
	beforeEach(() => {
		localStorage.clear();
		vi.mocked(updateWorkspaceDocumentRecord).mockReset();
		vi.mocked(updateWorkspaceDocumentRecord).mockImplementation((documentId, payload) =>
			Promise.resolve({
				document: makeDocument(documentId, {
					content: String(payload.content ?? ""),
					isDirty: false,
					version: 2,
				}),
				state: {
					workspaceDir: "/workspace/project-a",
					projectId: "project-a",
					documents: [],
				},
			}),
		);
		resetDocumentSaveQueueForTests();
		useDocumentsStore.getState().prepareWorkspaceLoad("reset");
		vi.mocked(toast.success).mockClear();
		vi.mocked(toast.info).mockClear();
		vi.mocked(toast.warning).mockClear();
	});

	afterEach(() => {
		cleanup();
		registerEditor(null);
	});

	it("swallows the browser save dialog for Ctrl+S and Cmd+S", () => {
		render(<DocumentSaveShortcut />);

		expect(pressSaveShortcut("ctrl").defaultPrevented).toBe(true);
		expect(pressSaveShortcut("meta").defaultPrevented).toBe(true);

		const otherKey = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "s" });
		act(() => {
			window.dispatchEvent(otherKey);
		});
		expect(otherKey.defaultPrevented).toBe(false);
	});

	it("flushes the editor before saving so the last keystrokes are not lost", async () => {
		useDocumentsStore
			.getState()
			.hydrateWorkspaceState(
				[makeDocument("doc-a", { content: "旧正文", isDirty: true })],
				[],
				"/workspace/project-a",
				"project-a",
			);
		const flush = vi.fn(() => {
			useDocumentsStore.getState().updateDocumentContent("doc-a", "旧正文加最后一笔");
		});
		registerEditor(fakeHandle(flush));
		render(<DocumentSaveShortcut />);

		pressSaveShortcut();

		expect(flush).toHaveBeenCalledOnce();
		await waitFor(() =>
			expect(vi.mocked(updateWorkspaceDocumentRecord).mock.calls.at(-1)?.[1]).toMatchObject({
				content: "旧正文加最后一笔",
			}),
		);
		expect(toast.success).toHaveBeenCalledWith("已保存");
	});

	it("reports an unchanged document instead of pretending to save", () => {
		useDocumentsStore
			.getState()
			.hydrateWorkspaceState([makeDocument("doc-a")], [], "/workspace/project-a", "project-a");
		registerEditor(fakeHandle(vi.fn()));
		render(<DocumentSaveShortcut />);

		pressSaveShortcut();

		expect(updateWorkspaceDocumentRecord).not.toHaveBeenCalled();
		expect(toast.info).toHaveBeenCalledWith("没有需要保存的改动");
	});

	it("keeps a version conflict untouched and tells the user why", () => {
		useDocumentsStore.getState().hydrateWorkspaceState(
			[
				makeDocument("doc-a", {
					isDirty: true,
					saveConflict: { server: null },
				}),
			],
			[],
			"/workspace/project-a",
			"project-a",
		);
		registerEditor(fakeHandle(vi.fn()));
		render(<DocumentSaveShortcut />);

		pressSaveShortcut();

		expect(updateWorkspaceDocumentRecord).not.toHaveBeenCalled();
		expect(toast.warning).toHaveBeenCalled();
	});

	it("still blocks the browser dialog when no document is open", () => {
		render(<DocumentSaveShortcut />);

		const event = pressSaveShortcut();

		expect(event.defaultPrevented).toBe(true);
		expect(toast.info).toHaveBeenCalledWith("当前没有打开的文档");
	});
});
