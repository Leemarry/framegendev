import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AssetLibraryFolder } from "@/domains/workspace/api/library-folders";
import {
	AssetLibraryFolderNameDialog,
	AssetLibraryFolders,
	folderDestinationOptions,
} from "./AssetLibraryFolders";

const folder = (id: string, name: string, parentId = ""): AssetLibraryFolder => ({
	createdAt: "2026-06-01T09:00:00Z",
	id,
	name,
	parentId,
	projectId: "project-1",
	updatedAt: "2026-06-01T09:00:00Z",
});

describe("folderDestinationOptions", () => {
	const folders = [
		folder("characters", "角色"),
		folder("portraits", "角色立绘", "characters"),
		folder("scenes", "场景"),
	];

	it("keeps every folder for an empty query", () => {
		expect(folderDestinationOptions(folders, "  ").map(({ folder: item }) => item.id)).toEqual([
			"scenes",
			"characters",
			"portraits",
		]);
	});

	it("matches a folder name and its descendants by path", () => {
		expect(folderDestinationOptions(folders, "角色").map(({ folder: item }) => item.id)).toEqual([
			"characters",
			"portraits",
		]);
		expect(folderDestinationOptions(folders, "立绘").map(({ folder: item }) => item.id)).toEqual([
			"portraits",
		]);
	});

	it("returns no options when nothing matches", () => {
		expect(folderDestinationOptions(folders, "不存在")).toEqual([]);
	});
});

describe("AssetLibraryFolders role presets", () => {
	it("opens a prefilled creation dialog from a preset role", () => {
		const onCreate = vi.fn();
		render(
			<AssetLibraryFolders
				controls={{
					folders: [],
					folderId: "",
					loading: false,
					onCreate,
					onDelete: vi.fn(),
					onNavigate: vi.fn(),
					onRefresh: async () => undefined,
					onRename: vi.fn(),
					roles: [{ id: "characters", label: "角色" }],
				}}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: "新建预设角色文件夹" }));
		fireEvent.click(screen.getByRole("button", { name: "角色" }));

		expect(onCreate).toHaveBeenCalledWith("角色");
	});

	it("starts a subfolder from a folder row", () => {
		const onCreateSubfolder = vi.fn();
		const target = folder("characters", "角色");
		render(
			<AssetLibraryFolders
				controls={{
					folders: [target],
					folderId: "",
					loading: false,
					onCreate: vi.fn(),
					onCreateSubfolder,
					onDelete: vi.fn(),
					onNavigate: vi.fn(),
					onRefresh: async () => undefined,
					onRename: vi.fn(),
				}}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: "在 角色 下新建子文件夹" }));

		expect(onCreateSubfolder).toHaveBeenCalledWith(target);
	});
});

it("prefills the folder name for a preset role", () => {
	render(
		<AssetLibraryFolderNameDialog
			initialName="角色"
			parentName="素材库根目录"
			onSave={async () => undefined}
			onClose={vi.fn()}
		/>,
	);

	expect(screen.getByLabelText("文件夹名称")).toHaveValue("角色");
});
