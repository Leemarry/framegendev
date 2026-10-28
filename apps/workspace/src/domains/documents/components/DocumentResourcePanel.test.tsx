import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MarkdownDocument } from "@/domains/documents/stores";
import type { SelectedGenerationAsset } from "@/domains/generation/api/generation";
import type { ResourceGenerationStatus } from "@/domains/generation/lib/resource-generation-status";
import { DocumentResourcePanel } from "./DocumentResourcePanel";

const data = vi.hoisted(() => ({
	assets: [] as SelectedGenerationAsset[],
	status: undefined as ResourceGenerationStatus | undefined,
	error: undefined as string | undefined,
}));
vi.mock("@/domains/documents/hooks/useDocumentGeneration", () => ({
	useDocumentGeneration: () => ({
		state: {
			checked: [],
			receipts: [],
			submitting: false,
			uncertain: false,
			error: data.error,
		},
		resources: [
			{
				id: "prop:d:section_a",
				documentId: "d",
				documentTitle: "道具册",
				blockId: "section_a",
				sectionId: "section_a",
				title: "钱袋",
				type: "prop",
				sourceCategory: "prop",
				headingLevel: 2,
				headingOccurrence: 1,
				markdown: "## 钱袋\n皮革",
				canGenerate: true,
				generatedImageCount: 0,
			},
		],
		eligible: ["section_a"],
		tasks: [],
		diagnostics: new Map(),
		selected: { assets: data.assets, isLoading: false },
		feed: { isLoading: false },
		history: { data: [], isLoading: false },
		statusFor: () => data.status,
		intent: { ids: [] },
		settingsOpen: false,
	}),
}));
vi.mock("@/domains/generation/components/BatchGenerationSettingsDialog", () => ({
	BatchGenerationSettingsDialog: () => null,
}));

const doc: MarkdownDocument = {
	id: "d",
	title: "道具册",
	category: "prop",
	content: "## 钱袋\n皮革",
	parentId: null,
	sortOrder: 0,
	version: 1,
	updatedAt: "",
	isDirty: false,
	comments: [],
	workbenchDraft: null,
};
const asset: SelectedGenerationAsset = {
	id: "image1",
	kind: "image",
	resourceType: "prop",
	resourceId: "section_a",
	sourceDocumentId: "d",
	url: "/image1.png",
	assetIndex: 0,
};
const Fixture = ({ autoOpen = true }: { autoOpen?: boolean }) => {
	const [open, setOpen] = useState(false);
	return (
		<>
			<button onClick={() => setOpen(true)}>打开资源栏</button>
			<DocumentResourcePanel
				projectId="p"
				document={doc}
				open={open}
				onOpen={() => setOpen(true)}
				onClose={() => setOpen(false)}
				autoOpen={autoOpen}
			/>
		</>
	);
};
beforeEach(() => {
	data.assets = [];
	data.status = undefined;
	data.error = undefined;
});
afterEach(cleanup);

it("keeps an empty resource panel closed until manually opened", () => {
	render(<Fixture />);
	expect(screen.queryByRole("complementary")).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "打开资源栏" }));
	expect(screen.getByText("还没有生成的资源")).toBeVisible();
});

it("opens existing images and respects closing until a new image arrives", () => {
	data.assets = [asset];
	const view = render(<Fixture />);
	expect(screen.getByRole("complementary", { name: "图片资源预览" })).toBeVisible();
	fireEvent.click(screen.getByRole("button", { name: "关闭资源栏" }));
	data.assets = [{ ...asset }];
	view.rerender(<Fixture />);
	expect(screen.queryByRole("complementary")).toBeNull();
	data.assets = [];
	view.rerender(<Fixture />);
	data.assets = [asset];
	view.rerender(<Fixture />);
	expect(screen.queryByRole("complementary")).toBeNull();
	data.assets = [{ ...asset, id: "image2", url: "/image2.png" }];
	view.rerender(<Fixture />);
	expect(screen.getByRole("complementary")).toBeVisible();
});

it("opens a pending generation and associates the card before its image exists", () => {
	const view = render(<Fixture />);
	data.status = { kind: "pending", label: "生成中", status: "running", taskId: "task1" };
	view.rerender(<Fixture />);
	expect(screen.getByRole("complementary")).toBeVisible();
	expect(screen.getByText("正在生成").closest("article")).toHaveAttribute(
		"data-generation-result",
		"section_a",
	);
	fireEvent.click(screen.getByRole("button", { name: "关闭资源栏" }));
	data.status = { ...data.status, updatedAt: "later" };
	view.rerender(<Fixture />);
	expect(screen.queryByRole("complementary")).toBeNull();
});

it("does not auto-open while the comments rail owns the right side", () => {
	const view = render(<Fixture autoOpen={false} />);
	data.assets = [asset];
	view.rerender(<Fixture autoOpen={false} />);
	expect(screen.queryByRole("complementary")).toBeNull();
	data.assets = [];
	view.rerender(<Fixture autoOpen={false} />);
	fireEvent.click(screen.getByRole("button", { name: "打开资源栏" }));
	expect(screen.getByText("还没有生成的资源")).toBeVisible();
});

it("ignores images belonging to another document", () => {
	data.assets = [{ ...asset, sourceDocumentId: "other" }];
	render(<Fixture />);
	expect(screen.queryByRole("complementary")).toBeNull();
});

it("keeps the header and error notices above the results list", () => {
	data.assets = [asset];
	data.error = "任务历史或参考素材尚未读取成功，请重试";
	render(<Fixture />);
	const panel = screen.getByRole("complementary", { name: "图片资源预览" });
	const top = panel.querySelector<HTMLElement>(".document-resource-top");
	const header = panel.querySelector<HTMLElement>(".document-resource-header");
	const notices = panel.querySelector<HTMLElement>(".document-resource-notices");
	const list = panel.querySelector<HTMLElement>(".document-results-list");

	expect(panel).toHaveAttribute("data-generation-results-scroll");
	expect(list).not.toHaveAttribute("data-generation-results-scroll");
	expect(list).toContainElement(panel.querySelector("[data-generation-result]"));
	expect(list).not.toContainElement(header);
	expect(list).not.toContainElement(notices);
	expect(top).toContainElement(header);
	expect(top).toContainElement(notices);
	expect(header).toContainElement(screen.getByRole("heading", { name: /生成结果/ }));
	expect(notices?.querySelector("[role='alert']")).toHaveTextContent(
		"任务历史或参考素材尚未读取成功，请重试",
	);
});
