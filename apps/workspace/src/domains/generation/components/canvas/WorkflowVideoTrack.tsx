import { useEffect, useRef, useState } from "react";

/** Independent thumbnail decoding never seeks the visible preview player. */
export function WorkflowVideoTrack({
	src,
	duration,
	start,
	end,
	currentTime,
	disabled,
	onBoundary,
	onSeek,
}: {
	src: string;
	duration: number;
	start: number;
	end: number;
	currentTime: number;
	disabled: boolean;
	onBoundary: (edge: "start" | "end", value: number) => void;
	onSeek: (time: number) => void;
}) {
	const [frames, setFrames] = useState<string[]>([]);
	const [failed, setFailed] = useState(false);
	const track = useRef<HTMLDivElement>(null);
	useEffect(() => {
		setFrames([]);
		setFailed(false);
		if (!duration) return;
		const video = document.createElement("video");
		video.crossOrigin = "anonymous";
		video.muted = true;
		video.preload = "auto";
		const canvas = document.createElement("canvas");
		canvas.width = 160;
		canvas.height = 90;
		let disposed = false,
			index = 0;
		const result: string[] = [];
		const fail = () => {
			if (!disposed) setFailed(true);
		};
		const timer = window.setTimeout(fail, 20000);
		video.onerror = fail;
		video.onloadeddata = () => {
			video.currentTime = Math.min(duration / 20, Math.max(0, duration - 0.001));
		};
		video.onseeked = () => {
			if (disposed) return;
			try {
				canvas.getContext("2d")!.drawImage(video, 0, 0, 160, 90);
				result.push(canvas.toDataURL("image/jpeg", 0.65));
				setFrames([...result]);
				index++;
				if (index < 10)
					video.currentTime = Math.min((duration * (index + 0.5)) / 10, duration - 0.001);
				else window.clearTimeout(timer);
			} catch {
				fail();
				window.clearTimeout(timer);
			}
		};
		video.src = src;
		return () => {
			disposed = true;
			window.clearTimeout(timer);
			video.onloadeddata = video.onseeked = video.onerror = null;
			video.pause();
			video.removeAttribute("src");
			video.load();
		};
	}, [src, duration]);
	const percent = (value: number) =>
		Number.isFinite(value) && duration > 0
			? Math.max(0, Math.min(100, (value / duration) * 100))
			: 0;
	const timeAt = (x: number) => {
		const rect = track.current!.getBoundingClientRect();
		return Math.max(0, Math.min(duration, ((x - rect.left) / rect.width) * duration));
	};
	const change = (edge: "start" | "end", value: number) => {
		const gap = Math.min(0.01, duration);
		onBoundary(
			edge,
			edge === "start"
				? Math.max(0, Math.min(value, (Number.isFinite(end) ? end : duration) - gap))
				: Math.min(duration, Math.max(value, (Number.isFinite(start) ? start : 0) + gap)),
		);
	};
	return (
		<div className="space-y-2">
			<p className="text-sm text-muted-foreground">拖动左右边界，选择保留的片段</p>
			<div
				ref={track}
				className="relative h-24 touch-none rounded border border-border bg-muted"
				onPointerDown={(event) => {
					if (!disabled && duration) onSeek(timeAt(event.clientX));
				}}
			>
				<div className="pointer-events-none flex h-full overflow-hidden rounded" aria-hidden="true">
					{Array.from({ length: 10 }, (_, index) => (
						<div key={index} className="min-w-0 flex-1">
							{frames[index] && (
								<img src={frames[index]} className="h-full w-full object-cover" alt="" />
							)}
						</div>
					))}
				</div>
				<div
					className="pointer-events-none absolute inset-y-0 left-0 bg-background/70"
					style={{ width: `${percent(start)}%` }}
				/>
				<div
					className="pointer-events-none absolute inset-y-0 right-0 bg-background/70"
					style={{ width: `${100 - percent(end)}%` }}
				/>
				<div
					className="pointer-events-none absolute inset-y-0 border-y-2 border-primary"
					style={{
						left: `${percent(start)}%`,
						width: `${Math.max(0, percent(end) - percent(start))}%`,
					}}
				/>
				<span
					className="pointer-events-none absolute inset-y-0 w-px bg-foreground"
					style={{ left: `${percent(currentTime)}%` }}
				/>
				{(["start", "end"] as const).map((edge) => (
					<button
						key={edge}
						type="button"
						role="slider"
						aria-label={edge === "start" ? "片段开始边界" : "片段结束边界"}
						aria-valuemin={edge === "start" ? 0 : start + Math.min(0.01, duration)}
						aria-valuemax={edge === "start" ? end - Math.min(0.01, duration) : duration}
						aria-valuenow={edge === "start" ? start : end}
						disabled={disabled || !duration}
						className="absolute inset-y-0 w-3 -translate-x-1/2 cursor-ew-resize rounded bg-primary focus-visible:outline-2 focus-visible:outline-offset-2"
						style={{ left: `${percent(edge === "start" ? start : end)}%` }}
						onPointerDown={(event) => {
							event.preventDefault();
							event.stopPropagation();
							event.currentTarget.setPointerCapture(event.pointerId);
						}}
						onPointerMove={(event) => {
							if (event.currentTarget.hasPointerCapture(event.pointerId))
								change(edge, timeAt(event.clientX));
						}}
						onPointerUp={(event) => {
							if (event.currentTarget.hasPointerCapture(event.pointerId))
								event.currentTarget.releasePointerCapture(event.pointerId);
						}}
						onKeyDown={(event) => {
							const value = edge === "start" ? start : end;
							if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
								event.preventDefault();
								change(
									edge,
									event.key === "Home"
										? 0
										: event.key === "End"
											? duration
											: value + (event.key === "ArrowLeft" ? -1 : 1) * (event.shiftKey ? 1 : 0.01),
								);
							}
						}}
					/>
				))}
			</div>
			<div className="flex justify-between text-xs text-muted-foreground" aria-hidden="true">
				{Array.from({ length: 5 }, (_, index) => (
					<span key={index}>{((duration * index) / 4).toFixed(2)}s</span>
				))}
			</div>
			{failed && (
				<p className="text-xs text-muted-foreground">
					缩略图读取失败，仍可通过视频预览和时间边界截取。
				</p>
			)}
		</div>
	);
}
