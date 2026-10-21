import {
	AlertTriangle,
	Captions,
	Clapperboard,
	Clock,
	Film,
	Image,
	LayoutList,
	Loader2,
	Mic2,
	Music2,
	RefreshCw,
	X,
} from "lucide-react";
import type React from "react";
import { useEffect } from "react";
import useSWR from "swr";
import { Button } from "@/shared/components/ui/button";
import {
	formatTimelineTime,
	type Episode,
	type EpisodeSection,
	type TimelineClip,
	type TimelineTrackType,
} from "@/domains/episode/lib/sample";
import type { MarkdownDocument } from "@/domains/documents/stores";
import { listDocumentSections } from "@/domains/documents/lib/sections";
import {
	getWorkspaceResolvedEpisode,
	workspaceResolvedEpisodeKey,
} from "@/domains/workspace/api/workspace";
import { cn } from "@/shared/lib/utils";

interface StoryboardTimelinePanelProps {
	document: MarkdownDocument;
	projectId: string;
	onClose: () => void;
}

const previewTrackTypes = ["video", "voiceover", "caption"] as const;
const autoTrackTypes = ["music", "asset"] as const;

const trackMeta: Record<
	TimelineTrackType,
	{
		empty: string;
		icon: React.ComponentType<{ className?: string }>;
		label: string;
		tone: string;
	}
> = {
	video: {
		icon: Film,
		label: "画面",
		empty: "未填写视觉描述",
		tone: "border-info-border bg-info-surface text-info-foreground",
	},
	voiceover: {
		icon: Mic2,
		label: "旁白",
		empty: "未填写旁白",
		tone: "border-success-border bg-success-surface text-success-foreground",
	},
	caption: {
		icon: Captions,
		label: "字幕",
		empty: "未填写对白字幕",
		tone: "border-warning-border bg-warning-surface text-warning-foreground",
	},
	music: {
		icon: Music2,
		label: "背景音乐",
		empty: "自动铺底",
		tone: "border-secondary bg-secondary text-secondary-foreground",
	},
	asset: {
		icon: Image,
		label: "素材",
		empty: "自动标记",
		tone: "border-border bg-muted text-muted-foreground",
	},
};

export const StoryboardTimelinePanel: React.FC<StoryboardTimelinePanelProps> = ({
	document,
	projectId,
	onClose,
}) => {
	const unsafeDraft = Boolean(document.isDirty || document.saveConflict);
	const hasGroups = listDocumentSections(document).length > 0;
	const canLoadEpisode = Boolean(document.id && projectId && hasGroups && !unsafeDraft);
	const { data, error, isLoading, isValidating, mutate } = useSWR(
		canLoadEpisode ? workspaceResolvedEpisodeKey(document.id, projectId) : null,
		() => getWorkspaceResolvedEpisode(document.id, projectId),
	);
	useEffect(() => {
		if (canLoadEpisode) void mutate();
	}, [canLoadEpisode, document.id, document.updatedAt, projectId, mutate]);
	const identityMatches =
		data?.documentId === document.id &&
		data.projectId === projectId &&
		(!data.documentUpdatedAt || data.documentUpdatedAt === document.updatedAt);
	const loading = isLoading || isValidating || (!data && !error);
	const episode =
		hasGroups && !unsafeDraft && !loading && !error && identityMatches ? data.episode : null;

	return (
		<aside
			aria-label="分镜资源栏"
			className="flex max-h-[45%] min-h-32 w-full shrink-0 flex-col border-t border-border bg-ide-panel text-ide-panel-foreground md:h-full md:max-h-none md:w-80 md:border-l md:border-t-0"
		>
			<header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-ide-toolbar px-3 text-ide-toolbar-foreground">
				<span className="grid size-7 shrink-0 place-items-center rounded-control border border-info-border bg-info-surface text-info-foreground">
					<Clapperboard className="size-4" />
				</span>
				<div className="min-w-0 flex-1">
					<h2 className="truncate text-sm font-semibold text-foreground">分镜资源</h2>
					<p className="truncate text-caption text-muted-foreground">
						{episode
							? `${episode.sections.length} 个组 · ${formatTimelineTime(episode.duration)}`
							: !hasGroups && !unsafeDraft
								? "0 个组"
								: "读取未完成"}
					</p>
				</div>
				<div className="flex shrink-0 items-center gap-0.5">
					<Button
						type="button"
						variant="ghost"
						size="icon"
						className="size-7 rounded-control"
						aria-label="刷新分镜资源"
						title="刷新分镜资源"
						disabled={loading || unsafeDraft || !hasGroups}
						onClick={() => void mutate()}
					>
						<RefreshCw className="size-4" />
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						className="size-7 rounded-control"
						aria-label="关闭资源栏"
						title="关闭资源栏"
						onClick={onClose}
					>
						<X className="size-4" />
					</Button>
				</div>
			</header>

			<div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
				<div className="flex flex-wrap items-center gap-1.5">
					{autoTrackTypes.map((type) => {
						const TrackIcon = trackMeta[type].icon;
						return (
							<span
								key={type}
								className={cn(
									"inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-caption font-medium",
									trackMeta[type].tone,
								)}
							>
								<TrackIcon className="size-3" />
								{trackMeta[type].label}
							</span>
						);
					})}
				</div>
				{unsafeDraft ? (
					<div
						role="status"
						className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-surface px-3 py-2.5 text-xs text-warning-foreground"
					>
						<AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
						<p>请先保存正文并处理文档冲突。</p>
					</div>
				) : !hasGroups ? (
					<GroupEmptyState />
				) : loading ? (
					<div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
						<Loader2 className="size-4 animate-spin text-primary" />
						正在读取分镜组...
					</div>
				) : error || !identityMatches ? (
					<div
						role="alert"
						className="space-y-2.5 rounded-lg border border-error-border bg-error-surface px-3 py-2.5 text-xs text-error-foreground"
					>
						<div className="flex items-start gap-2">
							<AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
							<p>分镜资源读取失败，请重试。</p>
						</div>
						<Button
							variant="outline"
							size="sm"
							className="h-7 bg-card"
							aria-label="重试读取分镜资源"
							onClick={() => void mutate()}
						>
							<RefreshCw className="size-3.5" />
							重试
						</Button>
					</div>
				) : episode && episode.sections.length > 0 ? (
					<div className="space-y-2.5">
						{episode.sections.map((section, index) => (
							<StoryboardSectionSummary
								key={section.id}
								episodeSection={section}
								index={index}
								clipsByTrack={clipsForSection(episode, section)}
							/>
						))}
					</div>
				) : (
					<GroupEmptyState />
				)}
			</div>
		</aside>
	);
};

const GroupEmptyState: React.FC = () => (
	<div className="flex flex-col items-center gap-1.5 px-4 py-10 text-center">
		<span className="grid size-10 place-items-center rounded-xl border border-border bg-card text-muted-foreground shadow-sm">
			<LayoutList className="size-5" />
		</span>
		<p className="mt-1 text-xs font-medium text-foreground">还没有识别到二级标题分镜组。</p>
		<p className="text-caption leading-relaxed text-muted-foreground">
			用二级标题（##）划分分镜组，保存后会在这里按组显示画面、旁白与字幕。
		</p>
	</div>
);

interface StoryboardSectionSummaryProps {
	clipsByTrack: Partial<Record<(typeof previewTrackTypes)[number], TimelineClip>>;
	episodeSection: EpisodeSection;
	index: number;
}

const StoryboardSectionSummary: React.FC<StoryboardSectionSummaryProps> = ({
	clipsByTrack,
	episodeSection,
	index,
}) => (
	<article className="rounded-xl border border-border/80 bg-card p-3 shadow-sm transition-[border-color,box-shadow] hover:border-border hover:shadow-md">
		<div className="flex items-start justify-between gap-2">
			<div className="min-w-0">
				<h3 className="truncate text-xs font-semibold leading-5 text-foreground">
					{episodeSection.title || `第 ${String(index + 1).padStart(2, "0")} 组`}
				</h3>
				<p className="mt-0.5 flex items-center gap-1 text-caption text-muted-foreground">
					<Clock className="size-3 shrink-0" />
					<span className="tabular-nums">
						{formatTimelineTime(episodeSection.start)} - {formatTimelineTime(episodeSection.end)}
					</span>
				</p>
			</div>
			<span className="grid size-5 shrink-0 place-items-center rounded-full border border-border bg-muted text-2xs font-semibold tabular-nums text-muted-foreground">
				{index + 1}
			</span>
		</div>
		<div className="mt-2.5 space-y-1">
			{previewTrackTypes.map((type) => (
				<TrackSummary key={type} clip={clipsByTrack[type]} type={type} />
			))}
		</div>
	</article>
);

interface TrackSummaryProps {
	clip?: TimelineClip;
	type: (typeof previewTrackTypes)[number];
}

const TrackSummary: React.FC<TrackSummaryProps> = ({ clip, type }) => {
	const TrackIcon = trackMeta[type].icon;
	const content = clip?.content.trim() || trackMeta[type].empty;

	return (
		<div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 rounded-control px-1 py-1">
			<div className="flex items-center gap-1.5">
				<span
					className={cn(
						"grid size-5 shrink-0 place-items-center rounded-chip border",
						trackMeta[type].tone,
					)}
				>
					<TrackIcon className="size-3" />
				</span>
				<span className="w-7 text-caption text-muted-foreground">{trackMeta[type].label}</span>
			</div>
			<p
				className={cn(
					"line-clamp-2 min-w-0 pt-0.5 text-xs leading-5",
					clip ? "text-foreground" : "text-muted-foreground/75",
				)}
			>
				{content}
			</p>
		</div>
	);
};

const clipsForSection = (episode: Episode, section: EpisodeSection) =>
	Object.fromEntries(
		previewTrackTypes.map((type) => [
			type,
			episode.tracks
				.find((track) => track.type === type)
				?.clips.find((clip) => clip.start === section.start && clip.end === section.end),
		]),
	) as Partial<Record<(typeof previewTrackTypes)[number], TimelineClip>>;
