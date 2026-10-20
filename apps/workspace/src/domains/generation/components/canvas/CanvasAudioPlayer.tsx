import { Pause, Play, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/hooks/useToast";
import { cn } from "@/shared/lib/utils";
import { formatClock } from "../../lib/media-clock";
import { decodeAudioPeaks } from "../../lib/workflow-audio-editing";

/**
 * 音频节点卡片里的播放器，照官方 `audioPlayer.vue` 迁移。
 *
 * 结构固定为三块：波形面板（柱子 + 播放头 + 透明定位条）、播放键、时间与音量。
 * 官方节点宽 360、波形高 96；素材节点是 220 宽，所以整体收一档：柱数减半、
 * 柱宽等比放大、波形降到 64 高，缩小后仍然是一根根清楚的柱子而不是一团灰。
 *
 * 隐藏的原生 `<audio>` 只负责解码播放，外观全部自绘。
 */

/** 柱子数量：官方 128 根铺 360px，这里按 220px 宽取一半，柱子等比变粗。 */
const WAVEFORM_BARS = 64;
/** 柱子所在坐标系的宽度，照官方 SVG 的 viewBox。 */
const WAVEFORM_VIEWBOX_WIDTH = 512;
/** 柱子步长与宽度：按柱数均分 viewBox，柱宽取步长一半（官方 128 柱即 4 / 2）。 */
const BAR_PITCH = WAVEFORM_VIEWBOX_WIDTH / WAVEFORM_BARS;
const BAR_WIDTH = BAR_PITCH / 2;
/** 柱子最大高度，对应官方 `peak * 78`。 */
const BAR_MAX_HEIGHT = 78;

/** 拖动时既要定位音频、又不能把节点拖走，这几个按压事件统一截停。 */
const stopPointer = (event: { stopPropagation: () => void }) => event.stopPropagation();

export function CanvasAudioPlayer({ src }: { src: string }) {
	const toast = useToast();
	const audio = useRef<HTMLAudioElement>(null);
	const [peaks, setPeaks] = useState<number[]>([]);
	const [waveformState, setWaveformState] = useState<"loading" | "ready" | "unavailable">(
		"loading",
	);
	const [failed, setFailed] = useState(false);
	const [playing, setPlaying] = useState(false);
	const [current, setCurrent] = useState(0);
	const [duration, setDuration] = useState(0);
	const [volume, setVolume] = useState(100);
	const [muted, setMuted] = useState(false);
	const seekable = duration > 0 && !failed;
	const progress = duration > 0 ? Math.min(100, Math.max(0, (current / duration) * 100)) : 0;

	useEffect(() => {
		const controller = new AbortController();
		if (!audio.current?.paused) audio.current?.pause();
		setPlaying(false);
		setCurrent(0);
		setDuration(0);
		setFailed(false);
		setPeaks([]);
		setWaveformState("loading");
		void decodeAudioPeaks(src, controller.signal, WAVEFORM_BARS)
			.then((next) => {
				if (controller.signal.aborted) return;
				setPeaks(next);
				setWaveformState(next.length ? "ready" : "unavailable");
			})
			// 解码失败只影响波形：能播放但浏览器不认的格式仍然保留播放与定位。
			.catch(() => {
				if (!controller.signal.aborted) setWaveformState("unavailable");
			});
		return () => controller.abort();
	}, [src]);

	// 播放中按帧推进播放头，和官方 requestAnimationFrame + timeupdate 的组合一致。
	useEffect(() => {
		if (!playing) return;
		let frame = 0;
		const tick = () => {
			setCurrent(audio.current?.currentTime ?? 0);
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	}, [playing]);

	const toggle = async () => {
		const element = audio.current;
		if (!element || !seekable) return;
		if (!element.paused) {
			element.pause();
			return;
		}
		try {
			await element.play();
		} catch (error) {
			// 用户主动暂停时浏览器抛 AbortError，不算播放失败。
			if (!(error instanceof DOMException && error.name === "AbortError"))
				toast.error("音频播放失败");
		}
	};

	const seek = (seconds: number) => {
		const element = audio.current;
		if (!element || !seekable || !Number.isFinite(seconds)) return;
		element.currentTime = Math.min(duration, Math.max(0, seconds));
		setCurrent(element.currentTime);
	};

	const changeVolume = (value: number) => {
		const element = audio.current;
		if (!element || !Number.isFinite(value)) return;
		element.volume = Math.min(100, Math.max(0, value)) / 100;
		element.muted = value === 0;
	};

	const toggleMute = () => {
		const element = audio.current;
		if (!element) return;
		if (!element.volume) element.volume = 1;
		element.muted = !(muted || !volume);
	};

	const silent = muted || !volume;
	return (
		// 容器不带 `nodrag`：鼠标扫到波形上同样能拖节点（官方只在控件上标 nodrag）。
		<div className="w-full min-w-0 text-foreground" onKeyDown={stopPointer}>
			<audio
				ref={audio}
				src={src}
				preload="auto"
				aria-label="节点音频"
				className="hidden"
				onLoadedMetadata={(event) =>
					setDuration(
						Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0,
					)
				}
				onDurationChange={(event) =>
					setDuration(
						Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0,
					)
				}
				onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime)}
				onPlay={() => setPlaying(true)}
				onPause={() => setPlaying(false)}
				onEnded={() => setPlaying(false)}
				onVolumeChange={(event) => {
					setVolume(Math.round(event.currentTarget.volume * 100));
					setMuted(event.currentTarget.muted);
				}}
				onError={() => {
					setFailed(true);
					setPlaying(false);
				}}
			/>
			<div
				className={cn(
					"rounded-md bg-muted px-2.5 py-1.5 transition-opacity",
					!seekable && "opacity-[0.65]",
				)}
			>
				<div className="relative h-16 rounded-[3px] has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-[4px] has-[input:focus-visible]:outline-primary">
					{peaks.length > 0 ? (
						[false, true].map((played) => (
							<svg
								key={String(played)}
								className={cn(
									"absolute inset-0 size-full",
									played ? "fill-primary" : "fill-muted-foreground/70",
								)}
								// 已播放部分与底色用同一份波形，只是横向裁到播放进度。
								style={played ? { clipPath: `inset(0 ${100 - progress}% 0 0)` } : undefined}
								viewBox={`0 0 ${WAVEFORM_VIEWBOX_WIDTH} 100`}
								preserveAspectRatio="none"
								aria-hidden="true"
							>
								{peaks.map((peak, index) => {
									const height = Math.max(2, peak * BAR_MAX_HEIGHT);
									return (
										<rect
											key={index}
											x={index * BAR_PITCH + (BAR_PITCH - BAR_WIDTH) / 2}
											y={50 - height / 2}
											width={BAR_WIDTH}
											height={height}
											rx={BAR_WIDTH / 2}
										/>
									);
								})}
							</svg>
						))
					) : (
						<span className="absolute inset-0 grid place-items-center text-[11px] text-muted-foreground">
							{failed
								? "无法播放音频"
								: waveformState === "loading"
									? "正在读取波形…"
									: "当前音频无法显示波形"}
						</span>
					)}
					{seekable && (
						<span
							aria-hidden="true"
							className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full bg-primary before:absolute before:left-1/2 before:top-0 before:size-1.5 before:-translate-x-1/2 before:-translate-y-[3px] before:rounded-full before:bg-inherit"
							style={{ left: `${progress}%` }}
						/>
					)}
					{/*
						定位条覆盖整个波形但不拦事件：只有滑块附近的拇指可拖，
						波形其余区域仍交给节点拖拽，和官方 `pointer-events: none` + 拇指 auto 一致。
					*/}
					<input
						type="range"
						aria-label="音频播放进度"
						aria-valuetext={`${formatClock(current)} / ${formatClock(duration)}`}
						className={cn(
							"nodrag nopan nowheel pointer-events-none absolute -inset-x-1.5 inset-y-0 h-full cursor-ew-resize appearance-none bg-transparent opacity-0",
							"[&::-webkit-slider-thumb]:h-16 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:cursor-ew-resize [&::-webkit-slider-thumb]:appearance-none",
							"[&::-moz-range-thumb]:h-16 [&::-moz-range-thumb]:w-3 [&::-moz-range-thumb]:cursor-ew-resize [&::-moz-range-thumb]:border-0",
							seekable &&
								"[&::-webkit-slider-thumb]:pointer-events-auto [&::-moz-range-thumb]:pointer-events-auto",
						)}
						min={0}
						max={duration || 1}
						step={0.01}
						value={current}
						disabled={!seekable}
						onPointerDown={stopPointer}
						onMouseDown={stopPointer}
						onDoubleClick={stopPointer}
						onChange={(event) => seek(event.target.valueAsNumber)}
						onKeyDown={(event) => {
							event.stopPropagation();
							if (event.key !== " ") return;
							event.preventDefault();
							void toggle();
						}}
					/>
				</div>
			</div>
			<div className="flex items-center gap-2 px-0.5 pt-2">
				<button
					type="button"
					aria-label={playing ? "暂停音频" : "播放音频"}
					title={playing ? "暂停" : "播放"}
					disabled={!seekable}
					className="nodrag nopan nowheel grid size-7 shrink-0 place-items-center rounded-full border border-primary/25 bg-primary/10 text-primary transition-colors hover:bg-primary/20 active:bg-primary/25 disabled:opacity-50 disabled:hover:bg-primary/10"
					onPointerDown={stopPointer}
					onMouseDown={stopPointer}
					onDoubleClick={stopPointer}
					onClick={() => void toggle()}
				>
					{playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
				</button>
				<span className="flex items-center gap-1 whitespace-nowrap text-[11px] tabular-nums text-muted-foreground">
					<span className="text-foreground">{formatClock(current)}</span>
					<span className="opacity-50">/</span>
					{formatClock(duration)}
				</span>
				<div
					className="ml-auto flex items-center gap-0.5"
					onPointerDown={stopPointer}
					onMouseDown={stopPointer}
					onDoubleClick={stopPointer}
				>
					<button
						type="button"
						aria-label={silent ? "取消静音" : "静音音频"}
						title={silent ? "取消静音" : "静音"}
						aria-pressed={silent}
						disabled={failed}
						className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
						onClick={toggleMute}
					>
						{silent ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
					</button>
					<input
						type="range"
						aria-label="音频音量"
						className="h-3.5 w-10 cursor-pointer accent-primary disabled:opacity-50"
						min={0}
						max={100}
						step={1}
						value={silent ? 0 : volume}
						disabled={failed}
						onPointerDown={stopPointer}
						onMouseDown={stopPointer}
						onDoubleClick={stopPointer}
						onChange={(event) => changeVolume(event.target.valueAsNumber)}
					/>
				</div>
			</div>
		</div>
	);
}
