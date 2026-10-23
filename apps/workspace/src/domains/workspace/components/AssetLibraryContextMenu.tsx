import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { FolderOpen, Heart, RotateCcw, Trash2, Wand2, X, Columns2 } from "lucide-react";

export type AssetLibraryContextMenuProps = {
	busy: boolean;
	favorite: boolean;
	selectedCount: number;
	trashMode: boolean;
	x: number;
	y: number;
	onClearSelection: () => void;
	onClose: () => void;
	onCompare?: () => void;
	onMove?: () => void;
	onRestore: () => void;
	onToggleFavorite: () => void;
	onTrash: () => void;
	onUse: () => void;
};

export function AssetLibraryContextMenu({
	busy,
	favorite,
	selectedCount,
	trashMode,
	x,
	y,
	onClearSelection,
	onClose,
	onCompare,
	onMove,
	onRestore,
	onToggleFavorite,
	onTrash,
	onUse,
}: AssetLibraryContextMenuProps) {
	const menuRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const close = (event: PointerEvent) => {
			if (menuRef.current?.contains(event.target as Node)) return;
			onClose();
		};
		const escape = (event: KeyboardEvent) => {
			if (event.key === "Escape") onClose();
		};
		document.addEventListener("pointerdown", close);
		document.addEventListener("keydown", escape);
		return () => {
			document.removeEventListener("pointerdown", close);
			document.removeEventListener("keydown", escape);
		};
	}, [onClose]);

	const action = (callback: () => void) => {
		onClose();
		callback();
	};
	const label = selectedCount > 1 ? `已选择 ${selectedCount} 项` : "素材操作";
	const left = Math.max(8, Math.min(x, window.innerWidth - 232));
	const top = Math.max(8, Math.min(y, window.innerHeight - 296));

	return createPortal(
		<div
			ref={menuRef}
			data-asset-context-menu
			role="menu"
			aria-label={label}
			className="fixed z-[70] grid w-56 gap-0.5 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg"
			style={{ left, top }}
			onContextMenu={(event) => event.preventDefault()}
		>
			<p className="px-2 py-1 text-xs font-medium text-muted-foreground">{label}</p>
			{trashMode ? (
				<MenuAction
					icon={<RotateCcw className="size-3.5" />}
					label="恢复"
					disabled={busy}
					onClick={() => action(onRestore)}
				/>
			) : (
				<>
					<MenuAction
						icon={<Heart className="size-3.5" />}
						label={favorite ? "取消收藏" : "收藏"}
						disabled={busy}
						onClick={() => action(onToggleFavorite)}
					/>
					<MenuAction
						icon={<Wand2 className="size-3.5" />}
						label="用于创作"
						disabled={busy}
						onClick={() => action(onUse)}
					/>
				</>
			)}
			{!trashMode && onCompare ? (
				<MenuAction
					icon={<Columns2 className="size-3.5" />}
					label="比较两张图片"
					disabled={busy}
					onClick={() => action(onCompare)}
				/>
			) : null}
			{!trashMode && selectedCount > 1 && onMove ? (
				<MenuAction
					icon={<FolderOpen className="size-3.5" />}
					label="移动到文件夹"
					disabled={busy}
					onClick={() => action(onMove)}
				/>
			) : null}
			<MenuAction
				icon={<Trash2 className="size-3.5" />}
				label={trashMode ? "彻底删除" : "移入回收站"}
				disabled={busy}
				onClick={() => action(onTrash)}
			/>
			{selectedCount > 1 ? (
				<MenuAction
					icon={<X className="size-3.5" />}
					label="取消选择"
					disabled={busy}
					onClick={() => action(onClearSelection)}
				/>
			) : null}
		</div>,
		document.body,
	);
}

function MenuAction({
	disabled,
	icon,
	label,
	onClick,
}: {
	disabled: boolean;
	icon: ReactNode;
	label: string;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			role="menuitem"
			className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs outline-none hover:bg-ide-list-hover focus-visible:bg-ide-list-hover disabled:opacity-50"
			disabled={disabled}
			onClick={onClick}
		>
			{icon}
			{label}
		</button>
	);
}
