import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaAsset } from "@/domains/workspace/api/media";
import { MaterialLibraryImportDialog } from "./MaterialLibraryImportDialog";

vi.mock("@/domains/workspace/api/library-folders", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/domains/workspace/api/library-folders")>();
	return {
		...actual,
		getLibraryFolders: vi.fn(async () => ({
			folders: [
				{
					id: "folder-a",
					projectId: "project-a",
					parentId: "",
					name: "角色",
					createdAt: "",
					updatedAt: "",
				},
				{
					id: "folder-b",
					projectId: "project-a",
					parentId: "",
					name: "场景",
					createdAt: "",
					updatedAt: "",
				},
			],
		})),
	};
});

const asset = (id: string, filename: string, folderId?: string): MediaAsset => ({
	id,
	kind: "image",
	filename,
	mimeType: "image/png",
	sizeBytes: 1024,
	url: `/media/${id}.png`,
	folderId,
	projectId: "project-a",
	createdAt: "2026-10-20T00:00:00Z",
	updatedAt: "2026-10-20T00:00:00Z",
});

const renderDialog = (
	props: Partial<React.ComponentProps<typeof MaterialLibraryImportDialog>> = {},
) =>
	render(
		<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
			<MaterialLibraryImportDialog
				open
				assetKind="image"
				projectId="project-a"
				mediaAssets={[
					asset("fixed-1", "角色-正面.png", "folder-a"),
					asset("fixed-2", "场景-白天.png", "folder-b"),
					asset("loose-1", "随手拍.png"),
				]}
				onConfirmSelection={() => undefined}
				onOpenChange={() => undefined}
				{...props}
			/>
		</SWRConfig>,
	);

/** 素材卡是 checkbox 角色，用文件名定位，避免数格子。 */
const assetNames = () =>
	screen
		.getAllByRole("checkbox")
		.map((card) => card.textContent ?? "")
		.map((text) => text.replace(/已选/g, "").trim());

beforeEach(() => {
	vi.clearAllMocks();
});

afterEach(() => {
	cleanup();
});

describe("MaterialLibraryImportDialog 的扁平与文件夹视图", () => {
	it("默认是扁平视图：不显示文件夹栏，所有素材一起列出来", () => {
		renderDialog();

		expect(screen.queryByRole("navigation", { name: "素材文件夹" })).toBeNull();
		expect(assetNames()).toHaveLength(3);
	});

	it("切到文件夹视图后按文件夹分组，点某个文件夹只看它自己的素材", async () => {
		renderDialog();

		fireEvent.click(screen.getByRole("button", { name: /文件夹/ }));

		const rail = await screen.findByRole("navigation", { name: "素材文件夹" });
		// 「全部素材」「未归档」两个伪文件夹，加上两个真实文件夹。
		expect(within(rail).getByRole("button", { name: /全部素材/ })).toBeTruthy();
		expect(within(rail).getByRole("button", { name: /未归档/ })).toBeTruthy();
		expect(within(rail).getByRole("button", { name: /角色/ })).toBeTruthy();
		expect(within(rail).getByRole("button", { name: /场景/ })).toBeTruthy();

		fireEvent.click(within(rail).getByRole("button", { name: /角色/ }));

		// 只剩 folder-a 里的那一张。
		expect(assetNames()).toHaveLength(1);
		expect(screen.getByText("角色-正面.png")).toBeTruthy();
	});

	it("未归档只列没有文件夹的素材", async () => {
		renderDialog();

		fireEvent.click(screen.getByRole("button", { name: /文件夹/ }));
		const rail = await screen.findByRole("navigation", { name: "素材文件夹" });
		fireEvent.click(within(rail).getByRole("button", { name: /未归档/ }));

		expect(assetNames()).toHaveLength(1);
		expect(screen.getByText("随手拍.png")).toBeTruthy();
	});
});

describe("文件夹视图里的上传目标", () => {
	it("选中文件夹时上传，把文件夹一起交给上传回调", async () => {
		const onUploadAsset = vi.fn(async (file: File, folderId?: string) =>
			asset("new-1", file.name, folderId),
		);
		renderDialog({ onUploadAsset });

		fireEvent.click(screen.getByRole("button", { name: /文件夹/ }));
		const rail = await screen.findByRole("navigation", { name: "素材文件夹" });
		fireEvent.click(within(rail).getByRole("button", { name: /场景/ }));

		const file = new File(["x"], "新场景.png", { type: "image/png" });
		fireEvent.change(screen.getByLabelText("上传图片素材"), { target: { files: [file] } });

		await waitFor(() => expect(onUploadAsset).toHaveBeenCalledWith(file, "folder-b"));
	});

	it("扁平视图下上传不带文件夹，落到未归档", async () => {
		const onUploadAsset = vi.fn(async (file: File) => asset("new-2", file.name));
		renderDialog({ onUploadAsset });

		const file = new File(["x"], "新图.png", { type: "image/png" });
		fireEvent.change(screen.getByLabelText("上传图片素材"), { target: { files: [file] } });

		await waitFor(() => expect(onUploadAsset).toHaveBeenCalledWith(file, undefined));
	});
});
