import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectInformationDialog } from "./ProjectInformationDialog";

afterEach(cleanup);

const mocks = vi.hoisted(() => ({
	update: vi.fn(),
	confirm: vi.fn(),
	deletePreset: vi.fn(),
	listPresets: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/domains/projects/api/projects", () => ({
	projectConfigKey: (id: string) => `/projects/${id}/config`,
	formatProjectStyleVersion: (version: string) => version,
	getProjectConfig: async () => ({
		projectStyleSupported: true,
		projectStyleDeleteSupported: true,
		name: "项目",
		description: "简介",
		styleVersions: [
			{ version: "v1", name: "手绘", prompt: "旧风格", referenceAssetIds: ["asset-a"] },
		],
	}),
	updateProjectConfig: mocks.update,
}));
vi.mock("@/domains/workspace/api/media", () => ({
	getMediaAssets: async () => ({
		assets: [{ id: "asset-a", kind: "image", filename: "参考图", url: "/asset-a" }],
	}),
	uploadMediaAsset: vi.fn(),
}));
vi.mock("@/domains/generation/api/prompt-presets", () => ({
	deletePromptPreset: mocks.deletePreset,
	listPromptPresets: mocks.listPresets,
	promptPresetsCategoryKey: (category: string) => category,
}));
vi.mock("@/shared/components/callable/ConfirmDialog", () => ({ confirmDialog: mocks.confirm }));
vi.mock("@/domains/generation/components/GenerationDialogShell", () => ({
	GenerationDialogShell: ({
		open,
		children,
		onOpenChange,
	}: {
		open: boolean;
		children: React.ReactNode;
		onOpenChange?: (open: boolean) => void;
	}) =>
		open ? (
			<div>
				<button type="button" onClick={() => onOpenChange?.(false)}>
					关闭
				</button>
				{children}
			</div>
		) : null,
}));
vi.mock("@/domains/generation/components/ReferenceSelectionDialog", () => ({
	ReferenceSelectionDialog: ({
		open,
		toolbarAction,
	}: {
		open: boolean;
		toolbarAction?: React.ReactNode;
	}) => (open ? <div aria-label="参考图选择">{toolbarAction}</div> : null),
}));
vi.mock("@/domains/generation/components/prompt-library", () => ({
	PromptLibraryDialog: () => null,
}));
vi.mock("@/domains/style-reverse/components/StyleReverseWorkspace", () => ({
	StyleReversePanel: ({ initialReferences }: { initialReferences: { assetId: string }[] }) => (
		<div>反推图片：{initialReferences.map((reference) => reference.assetId).join(",")}</div>
	),
}));

it("preserves selected reference IDs when saving a revised style", async () => {
	mocks.update.mockResolvedValue({
		config: {
			projectStyleSupported: true,
			name: "项目",
			styleVersions: [
				{ version: "v2", name: "手绘", prompt: "新风格", referenceAssetIds: ["asset-a"] },
			],
		},
	});
	render(
		<SWRConfig value={{ provider: () => new Map() }}>
			<ProjectInformationDialog projectId="p" open onOpenChange={vi.fn()} />
		</SWRConfig>,
	);
	await waitFor(() => expect(screen.getByDisplayValue("旧风格")).toBeTruthy());
	await waitFor(() => expect(screen.getByRole("button", { name: /风格参考图（1）/ })).toBeTruthy());
	fireEvent.change(screen.getByDisplayValue("旧风格"), { target: { value: "新风格" } });
	fireEvent.click(screen.getByRole("button", { name: "保存风格" }));
	await waitFor(() =>
		expect(mocks.update).toHaveBeenCalledWith("p", {
			style: { name: "手绘", prompt: "新风格", referenceAssetIds: ["asset-a"] },
		}),
	);
});

it("opens reverse from the reference chooser with the selected images", async () => {
	render(
		<SWRConfig value={{ provider: () => new Map() }}>
			<ProjectInformationDialog projectId="p" open onOpenChange={vi.fn()} />
		</SWRConfig>,
	);
	await waitFor(() => expect(screen.getByRole("button", { name: /风格参考图（1）/ })).toBeTruthy());
	fireEvent.click(screen.getByRole("button", { name: /风格参考图（1）/ }));
	fireEvent.click(screen.getByRole("button", { name: "反推风格" }));
	expect(screen.queryByLabelText("参考图选择")).toBeNull();
	expect(screen.getByText("反推图片：asset-a")).toBeTruthy();
});

it("closes right away with unsaved edits, without a second confirmation", async () => {
	mocks.confirm.mockClear();
	const onOpenChange = vi.fn();
	render(
		<SWRConfig value={{ provider: () => new Map() }}>
			<ProjectInformationDialog projectId="p" open onOpenChange={onOpenChange} />
		</SWRConfig>,
	);
	await waitFor(() => expect(screen.getByDisplayValue("旧风格")).toBeTruthy());
	fireEvent.change(screen.getByDisplayValue("旧风格"), { target: { value: "改了但没保存" } });
	fireEvent.click(screen.getByRole("button", { name: "关闭" }));
	expect(onOpenChange).toHaveBeenCalledWith(false);
	expect(mocks.confirm).not.toHaveBeenCalled();
});

it("shows saved styles below save and deletes a version without confirmation", async () => {
	mocks.confirm.mockClear();
	mocks.update.mockReset();
	mocks.update.mockResolvedValue({
		config: {
			projectStyleSupported: true,
			projectStyleDeleteSupported: true,
			name: "项目",
			styleVersions: [],
		},
	});
	render(
		<SWRConfig value={{ provider: () => new Map() }}>
			<ProjectInformationDialog projectId="p" open onOpenChange={vi.fn()} />
		</SWRConfig>,
	);
	const remove = await screen.findByRole("button", { name: "删除风格 手绘" });
	const save = screen.getByRole("button", { name: "保存风格" });
	expect(save.compareDocumentPosition(remove) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
	fireEvent.click(remove);
	await waitFor(() => expect(mocks.update).toHaveBeenCalledWith("p", { deleteStyleVersion: "v1" }));
	expect(mocks.confirm).not.toHaveBeenCalled();
	await screen.findByText("暂无已保存风格。");
});

it("deletes a selected user style entry without confirmation", async () => {
	mocks.listPresets.mockResolvedValueOnce([
		{ id: "reverse-1", name: "反推风格", category: "style", prompt: "共同画风", source: "user" },
	]);
	mocks.deletePreset.mockResolvedValue(undefined);
	render(
		<SWRConfig value={{ provider: () => new Map() }}>
			<ProjectInformationDialog projectId="p" open onOpenChange={vi.fn()} />
		</SWRConfig>,
	);
	const selector = await screen.findByLabelText("已有风格条目");
	fireEvent.change(selector, { target: { value: "reverse-1" } });
	fireEvent.click(screen.getByRole("button", { name: "删除风格条目 反推风格" }));
	await waitFor(() => expect(mocks.deletePreset).toHaveBeenCalledWith("reverse-1"));
	expect(mocks.confirm).not.toHaveBeenCalled();
});
