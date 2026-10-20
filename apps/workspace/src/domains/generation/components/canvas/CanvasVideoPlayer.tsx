import { Maximize2, Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { cn } from "@/shared/lib/utils";
import { formatClock } from "../../lib/media-clock";
import type { WorkflowMediaSize } from "../../lib/workflow-media-layout";

/** 控件区按压事件统一截停，避免拖动控件时把节点一起拖走。 */
const stopPointer = (event: { stopPropagation: () => void }) => event.stopPropagation();

/**
 * 进度条：对齐官方 `videoPlayer.vue` 的 `--el-slider-height: 2px` / 按钮 8px，
 * 是一条 2px 细轨道加 8px 圆点，而不是原生 `<input type="range">` 那根粗滑块
 * ——节点本身只有两百多像素宽，原生滑块在卡片里显得又粗又大。
 */
const seekSliderClassName = cn(
	"nodrag nopan nowheel [grid-area:progress] h-4 w-full cursor-pointer appearance-none bg-transparent disabled:cursor-default",
	"[&::-webkit-slider-runnable-track]:h-0.5 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-muted-foreground/45",
	"[&::-webkit-slider-thumb]:-mt-[3px] [&::-webkit-slider-thumb]:size-2 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary",
	"[&::-moz-range-track]:h-0.5 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-muted-foreground/45",
	"[&::-moz-range-thumb]:size-2 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-primary",
);

/** 官方控件按钮是 28×28，图标 15px。 */
const playerButtonClassName =
	"nodrag nopan nowheel grid size-7 shrink-0 place-items-center rounded text-foreground transition-colors hover:bg-foreground/10 disabled:opacity-50";

/** Shared node/history player. Keep the decoded video element until its replacement is ready. */
export function CanvasVideoPlayer({
	src,
	videoRef,
	compact = false,
	onMediaSize,
	controlsVisible = false,
	label = "视频预览",
	onReadyChange,
}: {
	src: string;
	videoRef?: RefObject<HTMLVideoElement | null>;
	compact?: boolean;
	onMediaSize?: (size: WorkflowMediaSize) => void;
	controlsVisible?: boolean;
	label?: string;
	onReadyChange?: (ready: boolean) => void;
}) {
	const host = useRef<HTMLDivElement>(null);
	const video = useRef<HTMLVideoElement | null>(null);
	const elements = useRef(new Map<string, HTMLVideoElement>());
	const requested = useRef(src);
	const pendingFrame = useRef<number | undefined>(undefined);
	const [layers, setLayers] = useState<{ active?: string; previous?: string }>({});
	const [failed, setFailed] = useState<string>();
	const [playing, setPlaying] = useState(false);
	const [muted, setMuted] = useState(false);
	const [current, setCurrent] = useState(0);
	const [duration, setDuration] = useState(0);
	const ready = layers.active === src && failed !== src;
	useLayoutEffect(() => {
		requested.current = src;
		video.current = layers.active ? (elements.current.get(layers.active) ?? null) : null;
		if (videoRef) videoRef.current = ready ? video.current : null;
		for (const [url, element] of elements.current) {
			if (url !== src) element.pause();
		}
		const pending = elements.current.get(src);
		if (pending) reveal(src, pending);
		return () => {
			if (videoRef) videoRef.current = null;
		};
	}, [src, layers.active, ready, videoRef]);
	useEffect(() => onReadyChange?.(ready), [ready, onReadyChange]);
	useEffect(() => {
		if (!layers.previous) return;
		const timer = window.setTimeout(() => setLayers((value) => ({ active: value.active })), 240);
		return () => window.clearTimeout(timer);
	}, [layers.active, layers.previous]);
	useEffect(
		() => () => {
			if (pendingFrame.current !== undefined) cancelAnimationFrame(pendingFrame.current);
		},
		[],
	);
	const reveal = (url: string, element: HTMLVideoElement) => {
		if (url !== requested.current || element.readyState < 2 || layers.active === url) return;
		if (pendingFrame.current !== undefined) cancelAnimationFrame(pendingFrame.current);
		pendingFrame.current = requestAnimationFrame(() => {
			pendingFrame.current = undefined;
			if (url !== requested.current || elements.current.get(url) !== element) return;
			setLayers((value) => ({ active: url, previous: value.active }));
			setFailed(undefined);
			setPlaying(false);
			setCurrent(element.currentTime);
			setDuration(Number.isFinite(element.duration) ? element.duration : 0);
			onMediaSize?.({ width: element.videoWidth, height: element.videoHeight });
		});
	};
	const urls = [
		...new Set([layers.previous, layers.active, src].filter((url): url is string => !!url)),
	];
	const seekable = ready && duration > 0;
	const toggle = () => {
		const element = video.current;
		if (!element) return;
		if (element.paused) void element.play().catch(() => setPlaying(false));
		else element.pause();
	};
	return (
		<div
			ref={host}
			className={cn(
				"group @container relative w-full overflow-hidden rounded bg-background",
				compact && "h-full",
			)}
		>
			{urls.map((url) => (
				<video
					key={url}
					ref={(element) => {
						if (element) elements.current.set(url, element);
						else elements.current.delete(url);
					}}
					src={url}
					crossOrigin="anonymous"
					playsInline
					preload="auto"
					muted={url !== layers.active || muted}
					aria-label={url === src ? label : undefined}
					aria-hidden={url !== src}
					draggable={false}
					className={cn(
						"pointer-events-none block w-full object-contain transition-opacity duration-200 motion-reduce:transition-none",
						compact ? "h-full" : "max-h-[70vh]",
						url !== (layers.previous ?? layers.active ?? src) && "absolute inset-0 size-full",
						url === layers.active || url === layers.previous ? "opacity-100" : "opacity-0",
					)}
					onLoadedData={(event) => reveal(url, event.currentTarget)}
					onCanPlay={(event) => reveal(url, event.currentTarget)}
					onError={() => {
						if (url === requested.current) setFailed(url);
					}}
					onTimeUpdate={(event) => {
						if (url === layers.active) setCurrent(event.currentTarget.currentTime);
					}}
					onPlay={() => {
						if (url === layers.active) setPlaying(true);
					}}
					onPause={() => {
						if (url === layers.active) setPlaying(false);
					}}
					onEnded={() => {
						if (url === layers.active) setPlaying(false);
					}}
				/>
			))}
			{failed === src && (
				<div className="absolute inset-x-2 top-2 flex justify-center" role="alert">
					<div className="flex items-center gap-2 rounded-md bg-background/90 px-2.5 py-1.5 text-xs text-foreground shadow-sm">
						视频加载失败
						<button
							type="button"
							className="nodrag nopan rounded p-1 hover:bg-muted"
							aria-label="重新加载视频"
							onClick={() => {
								setFailed(undefined);
								setLayers((value) => (value.active === src ? { previous: value.previous } : value));
								elements.current.get(src)?.load();
							}}
						>
							<RotateCcw className="size-3.5" />
						</button>
					</div>
				</div>
			)}
			<div
				className={cn(
					"nodrag nopan nowheel absolute inset-x-0 bottom-0 grid items-center gap-x-1 gap-y-0.5 p-2 pb-1",
					// 窄节点（卡片）：进度条单独一行，下面一行按钮；宽一点就并成一行。
					"grid-cols-[28px_auto_1fr_28px] grid-rows-[auto_auto]",
					"[grid-template-areas:'progress_progress_progress_progress''play_current_duration_volume']",
					"@min-[320px]:grid-cols-[28px_auto_minmax(32px,1fr)_auto_28px_28px] @min-[320px]:grid-rows-[auto]",
					"@min-[320px]:[grid-template-areas:'play_current_progress_duration_volume_fullscreen']",
					"bg-gradient-to-t from-background/85 to-transparent text-foreground",
					controlsVisible
						? "opacity-100"
						: "pointer-events-none opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100",
				)}
				onPointerDown={stopPointer}
				onMouseDown={stopPointer}
				onDoubleClick={stopPointer}
			>
				<input
					type="range"
					aria-label="视频播放进度"
					aria-valuetext={`${formatClock(current)} / ${formatClock(duration)}`}
					className={seekSliderClassName}
					min={0}
					max={duration || 1}
					step={0.01}
					value={Math.min(current, duration || 0)}
					disabled={!seekable}
					onPointerDown={stopPointer}
					onMouseDown={stopPointer}
					onChange={(event) => {
						const element = video.current;
						if (!element) return;
						element.currentTime = event.target.valueAsNumber;
						setCurrent(event.target.valueAsNumber);
					}}
				/>
				<button
					type="button"
					aria-label={playing ? "暂停视频" : "播放视频"}
					title={playing ? "暂停" : "播放"}
					disabled={!ready}
					onClick={toggle}
					className={cn(playerButtonClassName, "[grid-area:play]")}
				>
					{playing ? <Pause className="size-4" /> : <Play className="size-4" />}
				</button>
				<span className="[grid-area:current] whitespace-nowrap text-right text-[10px] tabular-nums @min-[320px]:text-[11px]">
					{formatClock(current)}
				</span>
				<span className="[grid-area:duration] whitespace-nowrap text-[10px] tabular-nums text-muted-foreground @min-[320px]:text-[11px]">
					<span className="mr-1 text-muted-foreground/60">/</span>
					{formatClock(duration)}
				</span>
				<button
					type="button"
					aria-label={muted ? "取消静音" : "静音视频"}
					title="音量 · 点击切换静音"
					disabled={!ready}
					onClick={() => {
						const element = video.current;
						if (element) setMuted(!muted);
					}}
					className={cn(playerButtonClassName, "[grid-area:volume]")}
				>
					{muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
				</button>
				<button
					type="button"
					aria-label="全屏播放"
					title="全屏"
					onClick={() => void host.current?.requestFullscreen?.()}
					className={cn(playerButtonClassName, "[grid-area:fullscreen] hidden @min-[320px]:grid")}
				>
					<Maximize2 className="size-4" />
				</button>
			</div>
		</div>
	);
}
