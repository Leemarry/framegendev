import { Pause, Play, SkipBack, SkipForward, Camera, Timer } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { cn } from "@/shared/lib/utils";

const formatTime = (seconds: number) => {
	if (!Number.isFinite(seconds) || seconds < 0) return "0.00";
	const minutes = Math.floor(seconds / 60);
	const rest = seconds % 60;
	return minutes > 0 ? `${minutes}:${rest.toFixed(2).padStart(5, "0")}` : rest.toFixed(2);
};

/**
 * Enlarged video player with frame scrubbing.
 *
 * Ported from Toonflow's enlarged `videoNode` player: the full-size view is
 * where you pick an arbitrary frame, because the small node preview is too
 * imprecise. Frame stepping uses a fixed 1/30s grid, which is the common
 * delivery rate and keeps single clicks predictable.
 */
export function WorkflowVideoFramePicker({
	src,
	label = "视频",
	busy,
	onExportFrame,
}: {
	src: string;
	label?: string;
	/** Exporting is async in the parent; disable stepping while it runs. */
	busy?: boolean;
	onExportFrame: (seconds: number) => void;
}) {
	const videoRef = useRef<HTMLVideoElement>(null);
	const [playing, setPlaying] = useState(false);
	const [duration, setDuration] = useState(0);
	const [current, setCurrent] = useState(0);
	const [manual, setManual] = useState("");

	useEffect(() => {
		const video = videoRef.current;
		if (!video) return;
		const onMeta = () => setDuration(Number.isFinite(video.duration) ? video.duration : 0);
		const onTime = () => setCurrent(video.currentTime);
		const onEnd = () => setPlaying(false);
		video.addEventListener("loadedmetadata", onMeta);
		video.addEventListener("timeupdate", onTime);
		video.addEventListener("ended", onEnd);
		return () => {
			video.removeEventListener("loadedmetadata", onMeta);
			video.removeEventListener("timeupdate", onTime);
			video.removeEventListener("ended", onEnd);
		};
	}, [src]);

	const seek = useCallback((seconds: number) => {
		const video = videoRef.current;
		if (!video) return;
		const limit = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : seconds;
		const next = Math.min(Math.max(0, seconds), Math.max(0, limit - 0.001));
		video.currentTime = next;
		setCurrent(next);
	}, []);

	const toggle = () => {
		const video = videoRef.current;
		if (!video) return;
		if (video.paused) {
			void video.play();
			setPlaying(true);
		} else {
			video.pause();
			setPlaying(false);
		}
	};

	/** Nudge by whole frames so a click lands on a stable timestamp. */
	const step = (frames: number) => {
		const video = videoRef.current;
		if (!video) return;
		video.pause();
		setPlaying(false);
		seek((video.currentTime || 0) + frames / 30);
	};

	return (
		<div className="flex h-full flex-col gap-3">
			<div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg bg-black/5">
				<video
					ref={videoRef}
					className="nodrag nopan nowheel max-h-full max-w-full"
					src={src}
					crossOrigin="anonymous"
					playsInline
					preload="metadata"
					controls={false}
					aria-label={`${label}预览`}
				/>
			</div>
			<div className="shrink-0 space-y-2">
				<div className="flex items-center gap-2">
					<span className="w-16 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
						{formatTime(current)}
					</span>
					<input
						type="range"
						aria-label="视频播放进度"
						className="h-1.5 flex-1 cursor-pointer accent-primary"
						min={0}
						max={Math.max(duration, 0.01)}
						step={0.01}
						value={Math.min(current, Math.max(duration, 0.01))}
						onChange={(event) => seek(Number(event.target.value))}
					/>
					<span className="w-16 shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
						{formatTime(duration)}
					</span>
				</div>
				<div className="flex flex-wrap items-center gap-1.5">
					<Button variant="ghost" size="sm" disabled={busy} onClick={() => seek(0)}>
						<SkipBack className="size-4" />
						首帧
					</Button>
					<Button variant="ghost" size="sm" disabled={busy} onClick={() => step(-1)}>
						上一帧
					</Button>
					<Button variant="outline" size="sm" disabled={busy} onClick={toggle}>
						{playing ? <Pause className="size-4" /> : <Play className="size-4" />}
						{playing ? "暂停" : "播放"}
					</Button>
					<Button variant="ghost" size="sm" disabled={busy} onClick={() => step(1)}>
						下一帧
					</Button>
					<Button
						variant="ghost"
						size="sm"
						disabled={busy}
						onClick={() => seek(Math.max(0, duration - 0.001))}
					>
						<SkipForward className="size-4" />
						尾帧
					</Button>
					<div className="ml-auto flex items-center gap-1.5">
						<Timer className="size-3.5 text-muted-foreground" />
						<Input
							aria-label="指定秒数"
							className="h-8 w-20"
							placeholder="秒"
							value={manual}
							onChange={(event) => setManual(event.target.value)}
							onKeyDown={(event) => {
								if (event.key !== "Enter") return;
								const value = Number(manual);
								if (Number.isFinite(value)) seek(value);
							}}
						/>
						<Button
							size="sm"
							disabled={busy}
							onClick={() => {
								const value = Number(manual);
								if (Number.isFinite(value) && manual.trim() !== "") seek(value);
							}}
						>
							跳转
						</Button>
					</div>
					<Button
						size="sm"
						disabled={busy || !Number.isFinite(current)}
						className={cn("shrink-0")}
						onClick={() => onExportFrame(current)}
					>
						<Camera className="size-4" />
						导出当前帧为图片节点
					</Button>
				</div>
			</div>
		</div>
	);
}
