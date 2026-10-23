import {
	AudioLines,
	Box,
	Eye,
	FileText,
	FolderPlus,
	Image as ImageIcon,
	Loader2,
	MoreVertical,
	Search,
	Trash2,
	UploadCloud,
	Video,
	X,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { formatBytes } from "@/domains/generation/hooks/useGenerationWorkspace.helpers";
import {
	deleteMediaAsset,
	updateMediaAsset,
	uploadMediaAsset,
	type MediaAsset,
} from "@/domains/workspace/api/media";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { apiResourceURL } from "@/shared/lib/api-base";
import { cn } from "@/shared/lib/utils";

const kindIcon = {
	image: ImageIcon,
	video: Video,
	audio: AudioLines,
	text: FileText,
	model: Box,
} as const;

const kindLabel = {
	image: "图片",
	video: "视频",
	audio: "音频",
	text: "文本",
	model: "模型",
} as const;

/**
 * Canvas-side asset library, ported from Toonflow's assetLibrary.vue: search the
 * project assets, preview media inline, rename/delete, and upload new files
 * straight onto the canvas. Dropping is handled by the canvas itself.
 */
export function CanvasAssetLibrary({
	assets,
	error,
	loading,
	onClose,
	onChanged,
	onRefresh,
	onUse,
	projectId,
}: {
	assets: MediaAsset[];
	error?: unknown;
	loading?: boolean;
	onClose: () => void;
	onChanged: () => void;
	onRefresh: () => void;
	onUse: (asset: MediaAsset) => void;
	projectId?: string | null;
}) {
	const [query, setQuery] = useState("");
	const [preview, setPreview] = useState<MediaAsset | null>(null);
	const [menu, setMenu] = useState<string | null>(null);
	const [renaming, setRenaming] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [notice, setNotice] = useState("");
	const uploadInput = useRef<HTMLInputElement>(null);

	const visible = useMemo(() => {
		const keyword = query.trim().toLowerCase();
		const list = assets.filter((asset) => !asset.trashedAt);
		return keyword ? list.filter((asset) => asset.filename.toLowerCase().includes(keyword)) : list;
	}, [assets, query]);

	const run = async (action: () => Promise<void>, failureMessage: string) => {
		setBusy(true);
		setNotice("");
		try {
			await action();
		} catch (failure) {
			setNotice(failure instanceof Error ? failure.message : failureMessage);
		} finally {
			setBusy(false);
		}
	};

	const upload = (files: File[]) =>
		run(async () => {
			for (const file of files) await uploadMediaAsset(file, projectId);
			onRefresh();
		}, "上传失败，请重试");

	return (
		<div
			data-workflow-popup=""
			role="region"
			aria-label="素材库"
			className="absolute bottom-16 left-4 z-20 flex max-h-96 w-72 flex-col rounded-lg border border-border bg-card p-2 shadow-md"
			onDoubleClick={(event) => event.stopPropagation()}
		>
			<div className="flex items-center gap-1">
				<div className="relative flex-1">
					<Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
					<Input
						aria-label="搜索素材"
						placeholder="搜索素材"
						value={query}
						onChange={(event) => setQuery(event.target.value)}
						onKeyDown={(event) => {
							event.stopPropagation();
							if (event.key === "Escape") setQuery("");
						}}
						className="h-8 pl-7 text-xs"
					/>
				</div>
				<input
					ref={uploadInput}
					aria-label="上传素材"
					type="file"
					className="sr-only"
					multiple
					accept="image/*,video/*,audio/*,.glb,.gltf,.fbx,.obj"
					onChange={(event) => {
						const files = Array.from(event.target.files ?? []);
						event.target.value = "";
						if (files.length) void upload(files);
					}}
				/>
				<Button
					size="icon"
					variant="ghost"
					title="上传素材"
					aria-label="上传素材"
					disabled={busy}
					onClick={() => uploadInput.current?.click()}
				>
					{busy ? <Loader2 className="size-4 animate-spin" /> : <UploadCloud className="size-4" />}
				</Button>
				<Button
					size="icon"
					variant="ghost"
					title="关闭素材库"
					aria-label="关闭素材库"
					onClick={onClose}
				>
					<X className="size-4" />
				</Button>
			</div>

			<div className="mt-2 min-h-0 flex-1 overflow-auto">
				{loading ? (
					<p role="status" className="p-3 text-xs text-muted-foreground">
						正在读取素材…
					</p>
				) : error ? (
					<div role="alert" className="space-y-2 p-3 text-xs text-destructive">
						素材加载失败
						<Button size="sm" variant="outline" onClick={onRefresh}>
							重试
						</Button>
					</div>
				) : visible.length === 0 ? (
					<p className="p-3 text-xs text-muted-foreground">
						{query ? "没有匹配的素材" : "还没有素材，拖入文件或点上传。"}
					</p>
				) : (
					<ul className="space-y-0.5">
						{visible.map((asset) => {
							const Icon = kindIcon[asset.kind] ?? FileText;
							const url = apiResourceURL(asset.url);
							return (
								<li key={asset.id} className="relative">
									<div className="group flex items-center gap-2 rounded px-1 py-1 hover:bg-muted">
										<button
											className="flex min-w-0 flex-1 items-center gap-2 text-left"
											title={`${asset.filename} · ${kindLabel[asset.kind] ?? asset.kind}`}
											onClick={() => setPreview(asset)}
											onDoubleClick={(event) => {
												event.stopPropagation();
												onUse(asset);
											}}
										>
											{asset.kind === "image" ? (
												<img src={url} alt="" className="size-8 shrink-0 rounded object-cover" />
											) : (
												<Icon className="size-4 shrink-0 text-muted-foreground" />
											)}
											<span className="min-w-0 flex-1">
												<span className="block truncate text-xs">{asset.filename}</span>
												<span className="block text-[10px] text-muted-foreground">
													{kindLabel[asset.kind] ?? asset.kind} · {formatBytes(asset.sizeBytes)}
												</span>
											</span>
										</button>
										<Button
											size="icon"
											variant="ghost"
											className="size-6"
											title="预览"
											aria-label={`预览 ${asset.filename}`}
											onClick={() => setPreview(asset)}
										>
											<Eye className="size-3.5" />
										</Button>
										<Button
											size="icon"
											variant="ghost"
											className="size-6"
											title="更多"
											aria-label={`更多 ${asset.filename}`}
											onClick={() => setMenu(menu === asset.id ? null : asset.id)}
										>
											<MoreVertical className="size-3.5" />
										</Button>
									</div>
									{menu === asset.id && (
										<div
											className={cn(
												"absolute right-1 top-8 z-10 flex gap-1 rounded-md border border-border bg-popover p-1 shadow-md",
											)}
										>
											<Button
												size="sm"
												variant="ghost"
												onClick={() => {
													setRenaming(asset.id);
													setMenu(null);
												}}
											>
												重命名
											</Button>
											<Button
												size="sm"
												variant="ghost"
												className="text-destructive"
												disabled={busy}
												onClick={() =>
													void run(async () => {
														await deleteMediaAsset(asset.id, projectId ?? undefined);
														onChanged();
														setMenu(null);
													}, "删除失败，请重试")
												}
											>
												<Trash2 className="size-3.5" />
												删除
											</Button>
										</div>
									)}
									{renaming === asset.id && (
										<Input
											autoFocus
											aria-label="素材名称"
											defaultValue={asset.filename}
											className="h-7 text-xs"
											onBlur={(event) => {
												const next = event.target.value.trim();
												setRenaming(null);
												if (next && next !== asset.filename)
													void run(async () => {
														await updateMediaAsset(asset.id, next, projectId);
														onChanged();
													}, "重命名失败，请重试");
											}}
											onKeyDown={(event) => {
												event.stopPropagation();
												if (event.key === "Enter") event.currentTarget.blur();
												if (event.key === "Escape") setRenaming(null);
											}}
										/>
									)}
								</li>
							);
						})}
					</ul>
				)}
			</div>

			{notice && (
				<p role="alert" className="mt-2 text-xs text-destructive">
					{notice}
				</p>
			)}
			<div className="mt-2 flex items-center gap-1 border-t border-border pt-2">
				<Button
					size="sm"
					variant="ghost"
					className="flex-1"
					disabled={busy}
					onClick={() => uploadInput.current?.click()}
				>
					<FolderPlus className="size-3.5" />
					上传到画布
				</Button>
				<Button size="sm" variant="ghost" disabled={busy} onClick={onRefresh}>
					刷新
				</Button>
			</div>

			{preview && (
				<div className="absolute inset-x-2 bottom-2 z-10 rounded-md border border-border bg-popover p-2 shadow-lg">
					<div className="mb-1 flex items-center justify-between gap-2">
						<span className="truncate text-xs" title={preview.filename}>
							{preview.filename}
						</span>
						<Button
							size="icon"
							variant="ghost"
							className="size-6"
							aria-label="关闭预览"
							onClick={() => setPreview(null)}
						>
							<X className="size-3.5" />
						</Button>
					</div>
					{preview.kind === "image" ? (
						<img
							src={apiResourceURL(preview.url)}
							alt={preview.filename}
							className="max-h-40 w-full rounded object-contain"
						/>
					) : preview.kind === "video" ? (
						<video
							src={apiResourceURL(preview.url)}
							aria-label={preview.filename}
							className="max-h-40 w-full rounded"
							controls
							playsInline
							preload="metadata"
						/>
					) : preview.kind === "audio" ? (
						<audio
							src={apiResourceURL(preview.url)}
							aria-label={preview.filename}
							className="w-full"
							controls
							preload="metadata"
						/>
					) : (
						<p className="text-xs text-muted-foreground">文本素材没有预览。</p>
					)}
					<Button
						size="sm"
						className="mt-2 w-full"
						onClick={() => {
							onUse(preview);
							setPreview(null);
						}}
					>
						放到画布
					</Button>
				</div>
			)}
		</div>
	);
}
