import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentSectionHistoryDialog } from "./DocumentSectionHistoryDialog";
import { useDocumentsStore, type MarkdownDocument } from "@/domains/documents/stores";
import {
	getWorkspaceDocumentHistory,
	getWorkspaceDocumentHistoryVersion,
} from "@/domains/workspace/api/workspace";

vi.mock("@/domains/workspace/api/workspace", async (original) => ({
	...(await original<object>()),
	getWorkspaceDocumentHistory: vi.fn(),
	getWorkspaceDocumentHistoryVersion: vi.fn(),
}));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn() }) }));

const currentContent = [
	"# 文档",
	"",
	"<!-- section-id: section_a -->",
	"## 第一场",
	"当前内容",
	"",
	"<!-- section-id: section_b -->",
	"## 第二场",
	"保持内容",
].join("\n");

const document: MarkdownDocument = {
	id: "doc",
	title: "Document",
	content: currentContent,
	parentId: null,
	sortOrder: 0,
	version: 4,
	updatedAt: "2026-10-15T00:00:00Z",
	isDirty: false,
	comments: [],
	workbenchDraft: null,
};

describe("DocumentSectionHistoryDialog", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		useDocumentsStore.setState({ projectId: "project", documents: [document] });
		vi.mocked(getWorkspaceDocumentHistory).mockResolvedValue({
			projectId: "project",
			documentId: "doc",
			items: [
				{
					hash: "old",
					summary: "old",
					message: "old",
					documentIds: ["doc"],
					paths: [],
					createdAt: document.updatedAt,
				},
			],
		});
		vi.mocked(getWorkspaceDocumentHistoryVersion).mockResolvedValue({
			projectId: "project",
			documentId: "doc",
			version: {
				hash: "old",
				documentId: "doc",
				title: "Document",
				content: currentContent.replace("当前内容", "旧内容"),
				path: "doc.md",
				createdAt: document.updatedAt,
			},
		});
	});
	afterEach(cleanup);

	it("restores only the selected section and keeps the other section unchanged", async () => {
		render(
			<SWRConfig
				value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}
			>
				<DocumentSectionHistoryDialog
					open
					projectId="project"
					document={document}
					onOpenChange={vi.fn()}
				/>
			</SWRConfig>,
		);
		const restore = await screen.findByRole("button", { name: "恢复此区块" });
		fireEvent.click(restore);
		await waitFor(() =>
			expect(useDocumentsStore.getState().documents[0]?.content).toContain("## 第一场\n旧内容"),
		);
		const content = useDocumentsStore.getState().documents[0]?.content ?? "";
		expect(content).toContain("## 第二场\n保持内容");
		expect(content).not.toContain("当前内容");
	});
});
