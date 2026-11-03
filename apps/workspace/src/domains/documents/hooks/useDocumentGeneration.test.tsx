import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SWRConfig } from "swr";
import type { PropsWithChildren } from "react";
import { useDocumentsStore, type MarkdownDocument } from "@/domains/documents/stores";
import { useDocumentGenerationStore } from "@/domains/documents/stores/document-generation";
import { useBatchGenerationSettingsPreferenceStore } from "@/domains/generation/stores/batch-generation-settings";
import { useMediaGenerationStore } from "@/domains/generation/stores/media-generation";
import type { GenerationBatchResponse } from "@/domains/generation/api/generation";
import type { WorkspaceDocumentResource } from "@/domains/workspace/api/workspace";
import { useDocumentGeneration } from "./useDocumentGeneration";

const mocks = vi.hoisted(() => ({
	submit: vi.fn(),
	resources: vi.fn(),
	history: vi.fn(),
	refresh: vi.fn(),
}));
vi.mock("@/domains/generation/api/generation", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/domains/generation/api/generation")>()),
	sendGenerationBatch: mocks.submit,
}));
vi.mock("@/domains/workspace/api/workspace", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/domains/workspace/api/workspace")>()),
	getWorkspaceDocumentResources: mocks.resources,
}));
vi.mock("@/domains/generation/lib/document-generation-history", () => ({
	loadDocumentGenerationHistory: mocks.history,
}));
vi.mock("@/domains/generation/lib/refresh-selected-assets", () => ({
	refreshSelectedGenerationAssetDependents: mocks.refresh,
}));
vi.mock("@/domains/generation/hooks/useSelectedGenerationAssets", () => ({
	useSelectedGenerationAssets: () => ({ assets: [], isLoading: false }),
}));
vi.mock("@/domains/generation/hooks/useSectionReferenceImages", () => ({
	useSectionReferenceImages: () => ({
		assets: [],
		assetsBySection: {},
		replaceSectionReferences: vi.fn(),
		error: undefined,
		isLoading: false,
		mutate: vi.fn(),
	}),
}));
vi.mock("@/domains/generation/hooks/useGenerationSettingsForm", () => ({
	useGenerationSettingsForm: () => ({
		isReady: true,
		promptInsertItems: [],
		catalog: {
			families: [{ id: "f", kind: "image", label: "Image" }],
			versions: [{ id: "v", familyId: "f", kind: "image", label: "V1" }],
			routes: [
				{
					id: "r",
					familyId: "f",
					versionId: "v",
					kind: "image",
					label: "Image",
					configured: true,
					status: "available",
					model: "m",
					provider: "openai",
					params: [],
					supportsReferenceUrls: false,
				},
			],
		},
	}),
}));

const resource: WorkspaceDocumentResource = {
	id: "prop:d:section_a",
	documentId: "d",
	documentTitle: "道具册",
	blockId: "section_a",
	sectionId: "section_a",
	title: "钱袋",
	headingLevel: 2,
	headingOccurrence: 1,
	markdown: "## 钱袋\n皮革钱袋",
	canGenerate: true,
	generatedImageCount: 0,
	type: "prop",
	sourceCategory: "prop",
};
const document: MarkdownDocument = {
	id: "d",
	title: "道具册",
	category: "prop",
	content: `<!-- section-id: section_a -->\n${resource.markdown}`,
	parentId: null,
	sortOrder: 0,
	version: 1,
	updatedAt: "",
	isDirty: false,
	comments: [],
	workbenchDraft: null,
};
const receipt: GenerationBatchResponse = {
	id: "batch",
	status: "submitted",
	total: 1,
	accepted: 1,
	failed: 0,
	items: [{ id: resource.id, index: 0, taskId: "task", status: "submitted" }],
};
const mount = (activeDocument = document) => {
	const cache = new Map();
	const wrapper = ({ children }: PropsWithChildren) => (
		<SWRConfig value={{ provider: () => cache, dedupingInterval: 0, shouldRetryOnError: false }}>
			{children}
		</SWRConfig>
	);
	return renderHook(() => useDocumentGeneration("p", activeDocument), { wrapper });
};
beforeEach(() => {
	vi.clearAllMocks();
	useDocumentsStore.setState({ projectId: "p", documents: [document], assets: [] });
	useDocumentGenerationStore.setState({ activeScope: null, eligible: [], scopes: {} });
	useMediaGenerationStore.setState({ optimisticStatuses: {} });
	useBatchGenerationSettingsPreferenceStore.setState({
		settingsByCategory: { prop: { image: { routeId: "r" } } },
		settingsByKind: {},
	});
	mocks.resources.mockResolvedValue({ resources: [resource] });
	mocks.history.mockResolvedValue([]);
	mocks.submit.mockResolvedValue(receipt);
});
afterEach(cleanup);

it("submits remembered settings directly, snapshots the section and refuses overlapping clicks", async () => {
	let resolve!: (response: GenerationBatchResponse) => void;
	mocks.submit.mockImplementation(
		() =>
			new Promise<GenerationBatchResponse>((done) => {
				resolve = done;
			}),
	);
	const { result } = mount();
	await waitFor(() => expect(result.current.eligible).toEqual(["section_a"]));
	act(() => {
		result.current.start(["section_a"], "正面视角");
		result.current.start(["section_a"]);
	});
	await waitFor(() => expect(mocks.submit).toHaveBeenCalledTimes(1));
	expect(result.current.settingsOpen).toBe(false);
	// 提交还没回执时，资源卡先显示「生成中」占位。
	expect(useMediaGenerationStore.getState().optimisticStatuses[resource.id]).toMatchObject({
		kind: "pending",
		message: "正在排队生成任务",
	});
	const request = mocks.submit.mock.calls[0][0];
	expect(request.items[0].request).toMatchObject({
		projectId: "p",
		documentId: "d",
		sectionId: "section_a",
		routeId: "r",
		prompt: "皮革钱袋\n\n正面视角",
		documentContext: { projectId: "p", documentId: "d", sectionId: "section_a" },
	});
	await act(async () => resolve(receipt));
	expect(result.current.state.receipts[0]).toEqual(receipt);
	expect(result.current.statusFor("section_a")?.kind).toBe("pending");
	expect(useDocumentsStore.getState().documents[0]).toEqual(document);
});
it("opens settings only for empty memory and reports invalid memory inline", async () => {
	useBatchGenerationSettingsPreferenceStore.setState({
		settingsByCategory: {},
		settingsByKind: {},
	});
	const { result } = mount();
	await waitFor(() => expect(result.current.eligible).toHaveLength(1));
	act(() => result.current.start(["section_a"]));
	expect(result.current.settingsOpen).toBe(true);
	act(() => {
		result.current.setSettingsOpen(false);
		useBatchGenerationSettingsPreferenceStore.setState({
			settingsByCategory: { prop: { image: { routeId: "removed" } } },
			settingsByKind: {},
		});
	});
	act(() => result.current.start(["section_a"]));
	expect(result.current.settingsOpen).toBe(false);
	expect(result.current.state.error).toContain("失效");
	expect(mocks.submit).not.toHaveBeenCalled();
});
it("refuses to submit while the document still has unsaved edits", async () => {
	const { result } = mount();
	await waitFor(() => expect(result.current.eligible).toHaveLength(1));
	useDocumentsStore.setState({ documents: [{ ...document, isDirty: true }] });
	act(() => result.current.start(["section_a"]));
	await waitFor(() => expect(result.current.state.error).toContain("尚未保存成功"));
	expect(mocks.submit).not.toHaveBeenCalled();
});
it("keeps sections eligible while autosave is still in flight", async () => {
	const { result } = mount();
	await waitFor(() => expect(result.current.eligible).toHaveLength(1));

	// 自动保存落盘前 isDirty 为 true。它不能参与 eligibility，否则打字时整列卡片的
	// 勾选和按钮会一起失效再恢复，右侧资源栏每敲一个字就闪一次。
	useDocumentsStore.setState({ documents: [{ ...document, isDirty: true }] });

	expect(result.current.eligible).toEqual(["section_a"]);
	expect(result.current.diagnostics.get("section_a")).toBe("");
});
it("retains the original all-rejected receipt and blocks automatic retries after an uncertain POST", async () => {
	const rejected = {
		...receipt,
		accepted: 0,
		failed: 1,
		status: "failed",
		items: [{ id: resource.id, index: 0, status: "failed", error: "没有额度" }],
	};
	mocks.submit.mockResolvedValueOnce(rejected).mockRejectedValueOnce(new Error("timeout"));
	const { result } = mount();
	await waitFor(() => expect(result.current.eligible).toHaveLength(1));
	act(() => result.current.start(["section_a"]));
	await waitFor(() => expect(result.current.state.receipts).toEqual([rejected]));
	// 服务端明确拒绝的子项不能停留在「生成中」。
	expect(useMediaGenerationStore.getState().optimisticStatuses[resource.id]).toMatchObject({
		kind: "failed",
		message: "没有额度",
	});
	act(() => result.current.start(["section_a"]));
	await waitFor(() => expect(result.current.state.uncertain).toBe(true));
	// 已发出但没有回执：保持占位并提示核对，而不是误报失败。
	expect(useMediaGenerationStore.getState().optimisticStatuses[resource.id]).toMatchObject({
		kind: "pending",
		message: "提交结果未知，请核对创作台任务",
	});
	act(() => result.current.start(["section_a"]));
	expect(mocks.submit).toHaveBeenCalledTimes(2);
	expect(result.current.state.receipts).toEqual([rejected]);
});

it("retains rejected items alongside accepted tasks in a partial receipt", async () => {
	const second = {
		...resource,
		id: "prop:d:section_b",
		blockId: "section_b",
		sectionId: "section_b",
		title: "水晶",
		markdown: "## 水晶\n透明球体",
	};
	const activeDocument = {
		...document,
		content: `${document.content}\n\n<!-- section-id: section_b -->\n${second.markdown}`,
	};
	useDocumentsStore.setState({ documents: [activeDocument] });
	mocks.resources.mockResolvedValue({ resources: [resource, second] });
	const partial = {
		...receipt,
		total: 2,
		failed: 1,
		status: "partial",
		items: [...receipt.items, { id: second.id, index: 1, status: "failed", error: "模型拒绝" }],
	};
	mocks.submit.mockResolvedValue(partial);
	const { result } = mount(activeDocument);
	await waitFor(() => expect(result.current.eligible).toHaveLength(2));
	act(() => result.current.start(["section_a", "section_b"]));
	await waitFor(() => expect(result.current.state.receipts).toEqual([partial]));
	expect(result.current.eligible).toEqual(["section_b"]);
	expect(result.current.state.receipts[0].total).toBe(2);
});
