import {
	Check,
	Folder,
	FolderPlus,
	Loader2,
	MoveRight,
	PencilLine,
	Sparkles,
	Trash2,
	X,
} from "lucide-react";
import { useState } from "react";
import type {
	AssetLibraryFolder,
	AssetLibraryFolderRole,
} from "@/domains/workspace/api/library-folders";
import type { MediaAsset } from "@/domains/workspace/api/media";
import { useAssetLibraryDrag } from "@/domains/workspace/components/AssetLibraryDragContext";
import {
	libraryFolderNameError,
	libraryFolderOptions,
} from "@/domains/workspace/lib/library-folders";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import {
	AlertDialog,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogTitle,
} from "@/shared/components/ui/alert-dialog";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/shared/components/ui/select";

export interface AssetLibraryFolderControls {
	folders: AssetLibraryFolder[];
	folderId: string;
	loading: boolean;
	error?: unknown;
	onNavigate: (id: string) => void;
	onCreate: (name?: string) => void;
	onCreateSubfolder?: (folder: AssetLibraryFolder) => void;
	onRename: (folder: AssetLibraryFolder) => void;
	onDelete: (folder: AssetLibraryFolder) => void;
	onReparent?: (folder: AssetLibraryFolder) => void;
	onRefresh: () => Promise<unknown>;
	/** 官方 folderRoles：新建时可直接套用的预设名称。 */
	roles?: AssetLibraryFolderRole[];
}

export function AssetLibraryFolders({ controls }: { controls: AssetLibraryFolderControls }) {
	const [menuOpen, setMenuOpen] = useState(false);
	const [roleOpen, setRoleOpen] = useState(false);
	const [dragOver, setDragOver] = useState<string | null>(null);
	const drag = useAssetLibraryDrag();
	const select = (id: string) => {
		controls.onNavigate(id);
		setMenuOpen(false);
	};
	const current = controls.folders.find((folder) => folder.id === controls.folderId);
	const rolePresets = controls.roles ?? [];
	const folderRowClass = (folderId: string) =>
		`asset-library-folder-row${dragOver === folderId ? " bg-primary/10 ring-1 ring-primary" : ""}`;
	const dropProps = (folderId: string) =>
		drag
			? {
					onDragEnter: (event: React.DragEvent<HTMLElement>) => {
						if (!drag.dragKeys.length) return;
						event.preventDefault();
						setDragOver(folderId);
					},
					onDragOver: (event: React.DragEvent<HTMLElement>) => {
						if (!drag.dragKeys.length) return;
						event.preventDefault();
						event.dataTransfer.dropEffect = "move";
					},
					onDragLeave: (event: React.DragEvent<HTMLElement>) => {
						if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
						setDragOver((value) => (value === folderId ? null : value));
					},
					onDrop: (event: React.DragEvent<HTMLElement>) => {
						if (!drag.dragKeys.length) return;
						event.preventDefault();
						setDragOver(null);
						drag.dropOnFolder(folderId);
					},
				}
			: {};
	const rows = (
		<nav aria-label="素材文件夹" className="asset-library-folder-list">
			<button
				type="button"
				className={folderRowClass("")}
				aria-current={!controls.folderId ? "page" : undefined}
				onClick={() => select("")}
				{...dropProps("")}
			>
				<Folder className="size-4 shrink-0" />
				<span>素材库根目录</span>
			</button>
			{libraryFolderOptions(controls.folders).map(({ folder, path }) => (
				<div
					key={folder.id}
					className="asset-library-folder-entry"
					style={{ paddingLeft: Math.min(path.length - 1, 6) * 12 }}
				>
					<button
						type="button"
						className={folderRowClass(folder.id)}
						aria-current={folder.id === controls.folderId ? "page" : undefined}
						title={path.map((entry) => entry.name).join(" / ")}
						onClick={() => select(folder.id)}
						{...dropProps(folder.id)}
					>
						<Folder className="size-4 shrink-0" />
						<span>{folder.name}</span>
					</button>
					{controls.onCreateSubfolder ? (
						<Button
							size="icon"
							variant="ghost"
							aria-label={`在 ${folder.name} 下新建子文件夹`}
							title="新建子文件夹"
							onClick={() => {
								setMenuOpen(false);
								controls.onCreateSubfolder?.(folder);
							}}
						>
							<FolderPlus className="size-3.5" />
						</Button>
					) : null}
					<Button
						size="icon"
						variant="ghost"
						aria-label={`重命名文件夹 ${folder.name}`}
						title="重命名文件夹"
						onClick={() => {
							setMenuOpen(false);
							controls.onRename(folder);
						}}
					>
						<PencilLine className="size-3.5" />
					</Button>
					{controls.onReparent ? (
						<Button
							size="icon"
							variant="ghost"
							aria-label={`移动文件夹 ${folder.name}`}
							title="移动文件夹"
							onClick={() => {
								setMenuOpen(false);
								controls.onReparent?.(folder);
							}}
						>
							<MoveRight className="size-3.5" />
						</Button>
					) : null}
					<Button
						size="icon"
						variant="ghost"
						aria-label={`删除文件夹 ${folder.name}`}
						title="删除空文件夹"
						onClick={() => {
							setMenuOpen(false);
							controls.onDelete(folder);
						}}
					>
						<Trash2 className="size-3.5" />
					</Button>
				</div>
			))}
			{controls.loading ? (
				<p role="status" className="p-3 text-xs text-muted-foreground">
					正在加载文件夹
				</p>
			) : null}
			{controls.error ? (
				<p role="alert" className="p-3 text-xs text-error-foreground">
					文件夹加载失败
				</p>
			) : null}
		</nav>
	);
	const actions = (
		<div className="asset-library-folder-label">
			<span>文件夹</span>
			<Button
				type="button"
				variant="ghost"
				size="icon"
				disabled={controls.loading || Boolean(controls.error)}
				aria-label="新建素材文件夹"
				title="新建素材文件夹"
				onClick={() => {
					setMenuOpen(false);
					controls.onCreate();
				}}
			>
				<FolderPlus className="size-4" />
			</Button>
			{rolePresets.length ? (
				<Popover open={roleOpen} onOpenChange={setRoleOpen}>
					<PopoverTrigger asChild>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							disabled={controls.loading || Boolean(controls.error)}
							aria-label="新建预设角色文件夹"
							title="新建预设角色文件夹"
						>
							<Sparkles className="size-4" />
						</Button>
					</PopoverTrigger>
					<PopoverContent align="end" className="w-44 p-1">
						<p className="px-2 py-1 text-xs font-medium text-muted-foreground">预设角色</p>
						<div className="grid max-h-72 gap-0.5 overflow-y-auto">
							{rolePresets.map((role) => (
								<Button
									key={role.id}
									type="button"
									variant="ghost"
									className="justify-start"
									onClick={() => {
										setMenuOpen(false);
										setRoleOpen(false);
										controls.onCreate(role.label);
									}}
								>
									{role.label}
								</Button>
							))}
						</div>
					</PopoverContent>
				</Popover>
			) : null}
		</div>
	);
	return (
		<>
			<div className="asset-library-folders-desktop">
				{actions}
				{rows}
			</div>
			<div className="asset-library-folders-mobile">
				<Popover open={menuOpen} onOpenChange={setMenuOpen}>
					<PopoverTrigger asChild>
						<Button variant="ghost" className="min-w-0 max-w-full" aria-label="选择素材文件夹">
							<Folder className="size-4 shrink-0" />
							<span className="truncate">
								{current?.name || (controls.folderId ? "文件夹不存在" : "素材库根目录")}
							</span>
						</Button>
					</PopoverTrigger>
					<PopoverContent
						className="asset-library-folder-menu w-72 max-w-[calc(100vw-2rem)] p-2"
						align="end"
					>
						{actions}
						{rows}
					</PopoverContent>
				</Popover>
			</div>
		</>
	);
}

export function AssetLibraryFolderNameDialog({
	folder,
	initialName,
	parentName,
	onSave,
	onClose,
}: {
	folder?: AssetLibraryFolder;
	initialName?: string;
	parentName: string;
	onSave: (name: string) => Promise<void>;
	onClose: () => void;
}) {
	const [name, setName] = useState(folder?.name || initialName || "");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState("");
	const submit = async (event: React.FormEvent) => {
		event.preventDefault();
		if (pending) return;
		const invalid = libraryFolderNameError(name);
		if (invalid) {
			setError(invalid);
			return;
		}
		setPending(true);
		setError("");
		try {
			await onSave(name.trim());
			onClose();
		} catch (err) {
			setError(err instanceof Error ? err.message : "文件夹保存失败，请重试。");
		} finally {
			setPending(false);
		}
	};
	return (
		<AlertDialog
			open
			onOpenChange={(open) => {
				if (!open && !pending) onClose();
			}}
		>
			<AlertDialogContent
				className="max-w-sm"
				onEscapeKeyDown={(event) => {
					if (pending) event.preventDefault();
				}}
			>
				<form onSubmit={(event) => void submit(event)} className="grid gap-4">
					<AlertDialogTitle>{folder ? "重命名文件夹" : "新建文件夹"}</AlertDialogTitle>
					<AlertDialogDescription className="break-all">{parentName}</AlertDialogDescription>
					<label className="grid gap-2 text-sm">
						文件夹名称
						<Input
							autoFocus
							value={name}
							disabled={pending}
							onChange={(event) => setName(event.target.value)}
							aria-invalid={Boolean(error)}
							aria-describedby={error ? "folder-name-error" : undefined}
						/>
					</label>
					{error ? (
						<p id="folder-name-error" role="alert" className="text-xs text-error-foreground">
							{error}
						</p>
					) : null}
					<div className="flex justify-end gap-2">
						<Button variant="outline" type="button" disabled={pending} onClick={onClose}>
							<X className="size-4" />
							取消
						</Button>
						<Button type="submit" disabled={pending}>
							{pending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
							{folder ? "保存" : "创建"}
						</Button>
					</div>
				</form>
			</AlertDialogContent>
		</AlertDialog>
	);
}

export function AssetLibraryFolderDeleteDialog({
	folder,
	parentName,
	onDelete,
	onClose,
}: {
	folder: AssetLibraryFolder;
	parentName: string;
	onDelete: () => Promise<void>;
	onClose: () => void;
}) {
	const [pending, setPending] = useState(false);
	const [error, setError] = useState("");
	const confirm = async () => {
		if (pending) return;
		setPending(true);
		setError("");
		try {
			await onDelete();
			onClose();
		} catch (err) {
			// httpClient rejects a plain ApiError object, not an Error; read .message from either
			// shape so a permanent failure (non-empty folder) is not shown as retryable.
			const message =
				err instanceof Error
					? err.message
					: typeof err === "object" &&
						  err !== null &&
						  "message" in err &&
						  typeof err.message === "string"
						? err.message
						: "";
			setError(message.trim() || "文件夹删除失败，请重试。");
		} finally {
			setPending(false);
		}
	};
	return (
		<AlertDialog open onOpenChange={(open) => !open && !pending && onClose()}>
			<AlertDialogContent
				className="max-w-sm"
				onEscapeKeyDown={(event) => {
					if (pending) event.preventDefault();
				}}
			>
				<div className="grid gap-4">
					<AlertDialogTitle>删除文件夹</AlertDialogTitle>
					<AlertDialogDescription className="break-all">
						将删除“{folder.name}”这个逻辑目录，不会删除其中的素材文件。仅空目录可以删除。
						<br />
						{parentName}
					</AlertDialogDescription>
					{error ? (
						<p role="alert" className="text-xs text-error-foreground">
							{error}
						</p>
					) : null}
					<div className="flex justify-end gap-2">
						<Button variant="outline" type="button" disabled={pending} onClick={onClose}>
							<X className="size-4" />
							取消
						</Button>
						<Button
							variant="destructive"
							type="button"
							disabled={pending}
							onClick={() => void confirm()}
						>
							{pending ? (
								<Loader2 className="size-4 animate-spin" />
							) : (
								<Trash2 className="size-4" />
							)}
							删除文件夹
						</Button>
					</div>
				</div>
			</AlertDialogContent>
		</AlertDialog>
	);
}

/** Returns all folder IDs whose parent chain eventually reaches ancestor (includes ancestor itself). */
function descendantIds(folders: AssetLibraryFolder[], ancestorId: string): Set<string> {
	const index = new Map<string, string>();
	for (const folder of folders) index.set(folder.id, folder.parentId);
	const result = new Set<string>([ancestorId]);
	for (const folder of folders) {
		let cur = folder.id;
		const seen = new Set<string>();
		while (cur !== "" && cur !== undefined && seen.add(cur)) {
			if (cur === ancestorId) {
				result.add(folder.id);
				break;
			}
			cur = index.get(cur) ?? "";
		}
	}
	return result;
}

export function AssetLibraryFolderMoveDialog({
	folder,
	folders,
	onMove,
	onClose,
}: {
	folder: AssetLibraryFolder;
	folders: AssetLibraryFolder[];
	onMove: (newParentId: string) => Promise<void>;
	onClose: () => void;
}) {
	const forbidden = descendantIds(folders, folder.id);
	const [destination, setDestination] = useState(folder.parentId || "");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState("");
	const changed = destination !== (folder.parentId || "");

	const submit = async () => {
		if (!changed || pending) return;
		setPending(true);
		setError("");
		try {
			await onMove(destination);
			onClose();
		} catch (err) {
			const message =
				err instanceof Error
					? err.message
					: typeof err === "object" &&
						  err !== null &&
						  "message" in err &&
						  typeof err.message === "string"
						? err.message
						: "";
			setError(message.trim() || "移动文件夹失败，请重试。");
		} finally {
			setPending(false);
		}
	};

	return (
		<AlertDialog open onOpenChange={(open) => !open && !pending && onClose()}>
			<AlertDialogContent
				className="max-w-sm"
				onEscapeKeyDown={(event) => {
					if (pending) event.preventDefault();
				}}
			>
				<div className="grid gap-4">
					<AlertDialogTitle>移动文件夹</AlertDialogTitle>
					<AlertDialogDescription className="break-all">
						将“{folder.name}”移动到同级或其他目录下。不能移动到它自己或它的子目录里。
					</AlertDialogDescription>
					<FolderDestinationSelect
						ariaLabel="选择目标目录"
						disabled={pending}
						excludedIds={forbidden}
						folders={folders}
						value={destination}
						onChange={setDestination}
					/>
					{error ? (
						<p role="alert" className="text-xs text-error-foreground">
							{error}
						</p>
					) : null}
					<div className="flex justify-end gap-2">
						<Button variant="outline" type="button" disabled={pending} onClick={onClose}>
							<X className="size-4" />
							取消
						</Button>
						<Button type="button" disabled={!changed || pending} onClick={() => void submit()}>
							{pending ? (
								<Loader2 className="size-4 animate-spin" />
							) : (
								<MoveRight className="size-4" />
							)}
							移动
						</Button>
					</div>
				</div>
			</AlertDialogContent>
		</AlertDialog>
	);
}

export function AssetLibraryMove({
	asset,
	folders,
	busy,
	onMove,
}: {
	asset: MediaAsset;
	folders: AssetLibraryFolder[];
	busy: boolean;
	onMove: (id: string) => Promise<void>;
}) {
	const [destination, setDestination] = useState(asset.folderId || "");
	const [error, setError] = useState("");
	const changed = destination !== (asset.folderId || "");
	const move = async () => {
		setError("");
		try {
			await onMove(destination);
		} catch (err) {
			setError(err instanceof Error ? err.message : "移动失败，请重试。");
		}
	};
	return (
		<div className="grid shrink-0 gap-2">
			<span className="text-xs text-muted-foreground">移动到</span>
			<FolderDestinationSelect
				ariaLabel="移动到文件夹"
				disabled={busy}
				folders={folders}
				value={destination}
				onChange={setDestination}
			/>
			{changed ? (
				<div className="flex gap-2">
					<Button size="sm" disabled={busy} onClick={() => void move()}>
						<Folder className="size-4" />
						移动
					</Button>
					<Button
						size="sm"
						variant="outline"
						disabled={busy}
						onClick={() => {
							setDestination(asset.folderId || "");
							setError("");
						}}
					>
						取消
					</Button>
				</div>
			) : null}
			{error ? (
				<p role="alert" className="text-xs text-error-foreground">
					{error}
				</p>
			) : null}
		</div>
	);
}

/** 按名称筛选移动目标；空关键字保留全部文件夹。 */
export function folderDestinationOptions(
	folders: AssetLibraryFolder[],
	query: string,
): ReturnType<typeof libraryFolderOptions> {
	const keyword = query.trim().toLowerCase();
	if (!keyword) return libraryFolderOptions(folders);
	return libraryFolderOptions(folders).filter(({ path }) =>
		path.some((entry) => entry.name.toLowerCase().includes(keyword)),
	);
}

function FolderDestinationSelect({
	ariaLabel,
	disabled,
	excludedIds,
	folders,
	onChange,
	value,
}: {
	ariaLabel: string;
	disabled: boolean;
	excludedIds?: ReadonlySet<string>;
	folders: AssetLibraryFolder[];
	onChange: (value: string) => void;
	value: string;
}) {
	const [query, setQuery] = useState("");
	const allOptions = libraryFolderOptions(folders);
	const options = folderDestinationOptions(folders, query).filter(
		({ folder }) => !excludedIds?.has(folder.id),
	);
	const selected = allOptions.find(({ folder }) => folder.id === value);
	const visibleOptions =
		selected && !options.some(({ folder }) => folder.id === selected.folder.id)
			? [selected, ...options]
			: options;

	return (
		<div className="grid gap-1.5">
			<Input
				aria-label="搜索目标文件夹"
				className="h-8 text-xs"
				placeholder="搜索文件夹"
				value={query}
				onChange={(event) => setQuery(event.target.value)}
			/>
			<Select
				value={value || "__root__"}
				onValueChange={(id) => onChange(id === "__root__" ? "" : id)}
				disabled={disabled}
			>
				<SelectTrigger aria-label={ariaLabel} className="w-full min-w-0">
					<SelectValue />
				</SelectTrigger>
				<SelectContent className="max-w-[calc(100vw-2rem)]">
					<SelectItem value="__root__">素材库根目录</SelectItem>
					{visibleOptions.map(({ folder, path }) => (
						<SelectItem
							key={folder.id}
							value={folder.id}
							className="min-w-0"
							title={path.map((entry) => entry.name).join(" / ")}
						>
							<span className="block max-w-[min(20rem,calc(100vw-4rem))] truncate">
								{path.map((entry) => entry.name).join(" / ")}
							</span>
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</div>
	);
}
