import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssetLibraryContextMenu } from "./AssetLibraryContextMenu";

const renderMenu = (
	overrides: Partial<React.ComponentProps<typeof AssetLibraryContextMenu>> = {},
) => {
	const onClose = vi.fn();
	const onToggleFavorite = vi.fn();
	const onTrash = vi.fn();
	const onRestore = vi.fn();
	const onUse = vi.fn();
	const onClearSelection = vi.fn();
	const onMove = vi.fn();
	const onCompare = vi.fn();
	render(
		<AssetLibraryContextMenu
			busy={false}
			favorite={false}
			selectedCount={2}
			trashMode={false}
			x={40}
			y={60}
			onClearSelection={onClearSelection}
			onClose={onClose}
			onCompare={onCompare}
			onMove={onMove}
			onRestore={onRestore}
			onToggleFavorite={onToggleFavorite}
			onTrash={onTrash}
			onUse={onUse}
			{...overrides}
		/>,
	);
	return {
		onClose,
		onToggleFavorite,
		onTrash,
		onRestore,
		onUse,
		onClearSelection,
		onMove,
		onCompare,
	};
};

describe("AssetLibraryContextMenu", () => {
	afterEach(cleanup);

	it("shows bulk actions and runs the favorite action once", () => {
		const callbacks = renderMenu();

		expect(screen.getByRole("menu", { name: "已选择 2 项" })).toBeTruthy();
		fireEvent.click(screen.getByRole("menuitem", { name: "收藏" }));

		expect(callbacks.onClose).toHaveBeenCalledOnce();
		expect(callbacks.onToggleFavorite).toHaveBeenCalledOnce();
	});

	it("switches to restore and permanent delete in trash mode", () => {
		renderMenu({ trashMode: true, selectedCount: 1 });

		expect(screen.getByRole("menuitem", { name: "恢复" })).toBeTruthy();
		expect(screen.getByRole("menuitem", { name: "彻底删除" })).toBeTruthy();
		expect(screen.queryByRole("menuitem", { name: "收藏" })).toBeNull();
	});

	it("moves multiple selected assets and hides the action for a single asset", () => {
		const callbacks = renderMenu();
		fireEvent.click(screen.getByRole("menuitem", { name: "移动到文件夹" }));

		expect(callbacks.onClose).toHaveBeenCalledOnce();
		expect(callbacks.onMove).toHaveBeenCalledOnce();

		cleanup();
		renderMenu({ selectedCount: 1 });
		expect(screen.queryByRole("menuitem", { name: "移动到文件夹" })).toBeNull();
	});

	it("compares exactly two selected images from the card menu", () => {
		const callbacks = renderMenu();
		fireEvent.click(screen.getByRole("menuitem", { name: "比较两张图片" }));

		expect(callbacks.onClose).toHaveBeenCalledOnce();
		expect(callbacks.onCompare).toHaveBeenCalledOnce();

		cleanup();
		renderMenu({ onCompare: undefined });
		expect(screen.queryByRole("menuitem", { name: "比较两张图片" })).toBeNull();
	});

	it("closes on Escape", () => {
		const callbacks = renderMenu();
		fireEvent.keyDown(document, { key: "Escape" });
		expect(callbacks.onClose).toHaveBeenCalledOnce();
	});
});
