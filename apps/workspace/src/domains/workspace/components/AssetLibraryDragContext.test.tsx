import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AssetLibraryFolder } from "@/domains/workspace/api/library-folders";
import { AssetLibraryDragProvider, useAssetLibraryDrag } from "./AssetLibraryDragContext";
import { AssetLibraryFolders, type AssetLibraryFolderControls } from "./AssetLibraryFolders";

const folder = (id: string, name: string): AssetLibraryFolder => ({
	createdAt: "2026-06-01T09:00:00Z",
	id,
	name,
	parentId: "",
	projectId: "project-1",
	updatedAt: "2026-06-01T09:00:00Z",
});

const controls = (folders: AssetLibraryFolder[]): AssetLibraryFolderControls => ({
	folders,
	folderId: "",
	loading: false,
	onCreate: vi.fn(),
	onDelete: vi.fn(),
	onNavigate: vi.fn(),
	onRefresh: async () => undefined,
	onRename: vi.fn(),
});

function Receiver({ onDrop }: { onDrop: (folderId: string, keys: string[]) => void }) {
	const drag = useAssetLibraryDrag();
	useEffect(() => drag?.registerDropHandler(onDrop), [drag, onDrop]);
	return (
		<button type="button" onClick={() => drag?.beginDrag(["a", "b"])}>
			开始拖动
		</button>
	);
}

describe("AssetLibraryDragContext", () => {
	afterEach(cleanup);

	it("routes a folder drop to the registered library handler once", () => {
		const onDrop = vi.fn();
		render(
			<AssetLibraryDragProvider>
				<Receiver onDrop={onDrop} />
				<AssetLibraryFolders controls={controls([folder("characters", "角色")])} />
			</AssetLibraryDragProvider>,
		);

		fireEvent.click(screen.getByRole("button", { name: "开始拖动" }));
		fireEvent.drop(screen.getAllByRole("button", { name: "素材库根目录" })[0]);
		expect(onDrop).toHaveBeenCalledWith("", ["a", "b"]);

		fireEvent.drop(screen.getAllByRole("button", { name: "角色" })[0]);
		expect(onDrop).toHaveBeenCalledOnce();
	});
});
