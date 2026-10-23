import { Loader2, Star, Tags } from "lucide-react";
import type React from "react";
import { useState } from "react";
import type { MediaAsset } from "@/domains/workspace/api/media";
import { formatBytes } from "@/domains/documents/components/project-asset-preview.helpers";
import { commonLibraryTags } from "@/domains/workspace/lib/library-selection";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Textarea } from "@/shared/components/ui/textarea";

export interface AssetLibraryBulkPanelProps {
	assets: MediaAsset[];
	busy: boolean;
	folderActions?: React.ReactNode;
	onApplyNote: (note: string) => void;
	onApplyRating: (rating: number) => void;
	onApplyTags: (added: string[], removed: string[]) => void;
	onCompare?: () => void;
	onRestore: () => void;
	onToggleFavorite: () => void;
	onTrash: () => void;
	onUse?: () => void;
	progress?: { done: number; total: number };
	trashMode: boolean;
}

const parseTagDraft = (draft: string) => {
	const tags: string[] = [];
	for (const raw of draft.split(",")) {
		const tag = raw.trim();
		if (tag && !tags.includes(tag)) tags.push(tag);
	}

	return tags;
};

/**
 * Official bulk panel: every action applies to all selected assets while the
 * properties that differ keep their own values.
 */
export function AssetLibraryBulkPanel({
	assets,
	busy,
	folderActions,
	onApplyNote,
	onApplyRating,
	onApplyTags,
	onCompare,
	onRestore,
	onToggleFavorite,
	onTrash,
	onUse,
	progress,
	trashMode,
}: AssetLibraryBulkPanelProps) {
	const commonTags = commonLibraryTags(assets);
	const [draft, setDraft] = useState(commonTags.join(", "));
	const [noteDraft, setNoteDraft] = useState("");
	const [ratingDraft, setRatingDraft] = useState<number | null>(null);
	const edited = parseTagDraft(draft);
	const tagsChanged =
		edited.length !== commonTags.length || edited.some((tag) => !commonTags.includes(tag));
	const totalBytes = assets.reduce((sum, asset) => sum + (asset.sizeBytes ?? 0), 0);
	const noteLength = Array.from(noteDraft).length;

	return (
		<div className="flex min-h-0 flex-col gap-4 overflow-y-auto bg-card p-4 text-xs">
			<header className="grid gap-1">
				<p className="text-sm font-medium">已选择 {assets.length} 项</p>
				<p className="text-muted-foreground">{formatBytes(totalBytes)}</p>
				{progress ? (
					<p role="status" className="flex items-center gap-1.5 text-muted-foreground">
						<Loader2 className="size-3 animate-spin" />
						正在处理 {progress.done}/{progress.total}
					</p>
				) : null}
			</header>
			<p className="text-muted-foreground">
				以下操作应用于全部选中素材。其他不同的属性保持各自的值。
			</p>
			<section className="grid gap-2 border-t border-border pt-3">
				<h3 className="flex items-center gap-1.5 font-medium">
					<Tags className="size-3.5" />
					共同标签
				</h3>
				<Input
					aria-label="共同标签"
					className="h-8"
					value={draft}
					disabled={busy}
					placeholder="用逗号分隔标签"
					onChange={(event) => setDraft(event.target.value)}
				/>
				<Button
					type="button"
					size="sm"
					variant="outline"
					className="w-full"
					disabled={busy || !tagsChanged}
					onClick={() => {
						const removed = commonTags.filter((tag) => !edited.includes(tag));
						const added = edited.filter((tag) => !commonTags.includes(tag));
						onApplyTags(added, removed);
					}}
				>
					{busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
					应用到全部
				</Button>
			</section>
			<section className="grid gap-2 border-t border-border pt-3">
				<h3 className="font-medium">共同评分</h3>
				<div role="group" aria-label="共同评分" className="flex gap-1">
					{[0, 1, 2, 3, 4, 5].map((value) => (
						<Button
							key={value}
							type="button"
							size="sm"
							variant={ratingDraft === value ? "default" : "outline"}
							className="size-7 p-0"
							aria-label={value === 0 ? "清除评分" : `设为 ${value} 星`}
							aria-pressed={ratingDraft === value}
							disabled={busy}
							onClick={() => setRatingDraft(value)}
						>
							{value === 0 ? (
								<span className="text-[10px]">0</span>
							) : (
								<Star
									className={`size-3.5 ${value <= (ratingDraft ?? -1) ? "fill-current" : ""}`}
								/>
							)}
						</Button>
					))}
				</div>
				<Button
					type="button"
					size="sm"
					variant="outline"
					className="w-full"
					disabled={busy || ratingDraft === null}
					onClick={() => {
						if (ratingDraft !== null) onApplyRating(ratingDraft);
					}}
				>
					应用评分
				</Button>
			</section>
			<section className="grid gap-2 border-t border-border pt-3">
				<h3 className="font-medium">共同备注</h3>
				<Textarea
					aria-label="共同备注"
					className="min-h-16 resize-y"
					value={noteDraft}
					disabled={busy}
					placeholder="留空后应用可清空备注"
					onChange={(event) => setNoteDraft(event.target.value)}
				/>
				<p className="text-right text-muted-foreground">{noteLength}/4000</p>
				<Button
					type="button"
					size="sm"
					variant="outline"
					className="w-full"
					disabled={busy || noteLength > 4000}
					onClick={() => onApplyNote(noteDraft)}
				>
					应用备注
				</Button>
			</section>
			<div className="grid gap-2 border-t border-border pt-3">
				{onUse ? (
					<Button type="button" size="sm" className="w-full" disabled={busy} onClick={onUse}>
						用于创作
					</Button>
				) : null}
				{onCompare ? (
					<Button
						type="button"
						size="sm"
						variant="outline"
						className="w-full"
						disabled={busy}
						onClick={onCompare}
					>
						比较两张图片
					</Button>
				) : null}
				{folderActions}
				<Button
					type="button"
					size="sm"
					variant="ghost"
					className="w-full"
					disabled={busy}
					onClick={onToggleFavorite}
				>
					切换收藏
				</Button>
				<Button
					type="button"
					size="sm"
					variant="ghost"
					className="w-full"
					disabled={busy}
					onClick={trashMode ? onRestore : onTrash}
				>
					{trashMode ? "恢复" : "移入回收站"}
				</Button>
			</div>
		</div>
	);
}
