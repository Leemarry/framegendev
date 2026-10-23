import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectDocumentSearchDialog } from "./ProjectDocumentSearchDialog";
import type { WorkspaceProject } from "@/domains/projects/api/projects";
import { useDocumentsStore, type MarkdownDocument } from "@/domains/documents/stores";
import { getWorkspaceDocuments } from "@/domains/workspace/api/workspace";

vi.mock("@/domains/workspace/api/workspace", async (original) => ({
	...(await original<object>()),
	getWorkspaceDocuments: vi.fn(),
}));

const project = (id: string, name: string) => ({ id, name }) as WorkspaceProject;
const document = (id: string, title: string, content: string): MarkdownDocument => ({
	id,
	title,
	content,
	parentId: null,
	sortOrder: 0,
	version: 1,
	updatedAt: "2026-10-23T00:00:00Z",
	isDirty: false,
	comments: [],
	workbenchDraft: null,
});

describe("ProjectDocumentSearchDialog", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		useDocumentsStore.setState({
			projectId: "p1",
			documents: [document("doc-a", "当前文档", "这里包含目标词")],
		});
		vi.mocked(getWorkspaceDocuments).mockImplementation(async (projectId) => {
			if (projectId === "p3") throw new Error("offline");
			return { documents: [document("doc-b", "目标词文档", "正文")] } as never;
		});
	});
	afterEach(cleanup);

	it("searches titles and bodies across projects while keeping partial results", async () => {
		const onOpenDocument = vi.fn();
		render(
			<SWRConfig
				value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}
			>
				<ProjectDocumentSearchDialog
					open
					projects={[project("p1", "项目一"), project("p2", "项目二"), project("p3", "项目三")]}
					onOpenChange={vi.fn()}
					onOpenDocument={onOpenDocument}
				/>
			</SWRConfig>,
		);
		fireEvent.change(screen.getByPlaceholderText("搜索所有项目文档标题和正文"), {
			target: { value: "目标词" },
		});
		await waitFor(() => expect(screen.getByText("找到 2 个匹配")).toBeTruthy());
		expect(screen.getByText("部分项目文档加载失败，已展示其余项目的文档。")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: /目标词文档/ }));
		expect(onOpenDocument).toHaveBeenCalledWith(expect.objectContaining({ id: "p2" }), "doc-b");
	});
});
