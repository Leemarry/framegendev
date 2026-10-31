import { ChevronLeft, ChevronRight, Pause, Play, SkipBack } from "lucide-react";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Episode, TimelineClip } from "../lib/sample";
import { getEpisodeVideoClips, isEpisodeVideoClipPlayable } from "../lib/media-assets";
import { defaultClipEdit, formatFrameTime, frameTime, sourceTimeForClip } from "../lib/nle-editing";
import { useNLEMediaGain } from "./useNLEMediaGain";
import { EpisodeNLEAudio } from "./EpisodeNLEAudio";
export { sourceTimeForClip } from "../lib/nle-editing";

function captionFontFamilyCSS(
	fontFamily: NonNullable<TimelineClip["captionStyle"]>["fontFamily"],
): string | undefined {
	switch (fontFamily) {
		case "microsoft-yahei":
			return '"Microsoft YaHei", "Microsoft JhengHei", sans-serif';
		case "simsun":
			return 'SimSun, "Songti SC", serif';
		case "simhei":
			return 'SimHei, "Heiti SC", sans-serif';
		default:
			return undefined;
	}
}

function captionBackgroundCSS(color?: string, opacity?: number): string | undefined {
	if (!color || !/^#[0-9a-f]{6}$/i.test(color) || opacity === undefined || opacity <= 0) {
		return undefined;
	}
	const alpha = Math.min(100, Math.max(0, opacity)) / 100;
	const red = Number.parseInt(color.slice(1, 3), 16);
	const green = Number.parseInt(color.slice(3, 5), 16);
	const blue = Number.parseInt(color.slice(5, 7), 16);
	return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

interface Props {
	episode: Episode;
	seekTime?: number;
	seekNonce?: number;
	onTimeChange?: (time: number) => void;
}

export interface EpisodeNLEPlayerHandle {
	togglePlayback: () => void;
	stepFrames: (frames: number) => void;
}

export const EpisodeNLEPlayer = forwardRef<EpisodeNLEPlayerHandle, Props>(function EpisodeNLEPlayer(
	{ episode, seekTime = 0, seekNonce = 0, onTimeChange }: Props,
	ref,
) {
	const [time, setTime] = useState(seekTime);
	const [playing, setPlaying] = useState(false);
	const [error, setError] = useState("");
	const video = useRef<HTMLVideoElement>(null);
	const timeRef = useRef(time);
	const videoClips = getEpisodeVideoClips(episode);
	const playableClips = videoClips?.filter(isEpisodeVideoClipPlayable) ?? [];
	const firstPlayableClip = playableClips[0];
	const lastPlayableEnd = playableClips.at(-1)?.end ?? 0;
	const clip = videoClips?.find((item) => time >= item.start && time < item.end);
	const atPlayableEnd = playableClips.length > 0 && time >= lastPlayableEnd - 1e-6;
	const edit = { ...defaultClipEdit, ...clip?.edit };
	const temperature = edit.temperature ?? 1;
	const findNextPlayableClip = (current: TimelineClip) => {
		const index = videoClips?.findIndex((item) => item.id === current.id) ?? -1;
		if (index < 0) return undefined;
		return videoClips?.slice(index + 1).find(isEpisodeVideoClipPlayable);
	};
	const findPlayableClipAtOrAfter = (value: number) =>
		playableClips.find((item) => item.end > value + 1e-6);
	const nextPreloadUrl = clip ? findNextPlayableClip(clip)?.videoUrl : undefined;
	useNLEMediaGain(video, clip ? `${clip.id}:${clip.videoUrl}` : undefined, edit.volume, playing, {
		fadeIn: edit.fadeIn,
		fadeOut: edit.fadeOut,
		localTime: clip ? Math.max(0, time - clip.start) : 0,
		duration: clip ? clip.end - clip.start : 0,
	});
	const audioClips = episode.tracks
		.filter((track) => track.type === "voiceover" || track.type === "music")
		.flatMap((track) => track.clips)
		.filter((item) => item.audioUrl);
	const captions = episode.tracks
		.filter((track) => track.type === "caption")
		.flatMap((track) => track.clips)
		.filter((item) => time >= item.start && time < item.end);
	const captionPositions = ["top", "center", "bottom"] as const;
	const captionGroups = captionPositions
		.map((position) => ({
			position,
			items: captions.filter((item) => (item.captionStyle?.position ?? "bottom") === position),
		}))
		.filter((group) => group.items.length > 0);
	const updateTime = (value: number) => {
		const next = Math.max(0, Math.min(value, episode.duration));
		timeRef.current = next;
		setTime(next);
		onTimeChange?.(next);
	};
	const seek = (value: number) => {
		updateTime(frameTime(value));
		const nextClip = videoClips.find((item) => value >= item.start && value < item.end);
		if (nextClip && nextClip.id === clip?.id && video.current)
			video.current.currentTime = sourceTimeForClip(nextClip, value);
	};
	const stepFrames = (frames: number) => {
		setPlaying(false);
		seek(timeRef.current + frames / 30);
	};
	const togglePlayback = () => {
		setError("");
		if (playing) {
			setPlaying(false);
			return;
		}
		const target =
			clip && isEpisodeVideoClipPlayable(clip)
				? clip
				: (findPlayableClipAtOrAfter(timeRef.current) ??
					(timeRef.current >= lastPlayableEnd - 1e-6 ? firstPlayableClip : undefined));
		if (!target) {
			setError("当前片段缺少可播放媒体");
			return;
		}
		if (target.id !== clip?.id || timeRef.current >= lastPlayableEnd - 1e-6) seek(target.start);
		setPlaying(true);
	};
	const handleClipEnded = (endedClip: TimelineClip) => {
		// 连续播放只看“下一条可预览片段”，不把中间未生成的分镜当成播放失败。
		// 片段槽位可能长于真实素材（例如 15s 槽位里只有 10s 成片），
		// 原生 ended 会早于 clip.end 触发，这里直接接到下一段。
		const nextClip = findNextPlayableClip(endedClip);
		if (nextClip) {
			updateTime(nextClip.start);
			return;
		}
		updateTime(Math.min(endedClip.end, episode.duration));
		setPlaying(false);
	};
	const retry = () => {
		setError("");
		if (!clip?.videoUrl) {
			setError("当前片段缺少可播放媒体");
			return;
		}
		const element = video.current;
		if (!element) return;
		const play = () => {
			element.currentTime = sourceTimeForClip(clip, timeRef.current);
			void element.play().then(
				() => setPlaying(true),
				() => setError("媒体播放失败，请检查素材或重试"),
			);
		};
		element.addEventListener("loadedmetadata", play, { once: true });
		element.load();
	};
	useEffect(() => {
		updateTime(seekTime);
		setPlaying(false);
		if (clip && video.current) video.current.currentTime = sourceTimeForClip(clip, seekTime);
	}, [seekTime, seekNonce]);
	useEffect(() => {
		if (clip && video.current && video.current.readyState >= 1)
			video.current.currentTime = sourceTimeForClip(clip, timeRef.current);
	}, [clip?.id, edit.sourceIn, edit.speed]);
	useEffect(() => {
		setError("");
	}, [clip?.id, clip?.videoUrl]);
	useEffect(() => {
		if (!nextPreloadUrl) return;
		// 下一条成片提前进缓存，避免 ended 后才开始请求导致切换空档。
		const preloader = document.createElement("video");
		preloader.preload = "auto";
		preloader.muted = true;
		preloader.src = nextPreloadUrl;
		preloader.load();
		return () => {
			preloader.removeAttribute("src");
			preloader.load();
		};
	}, [nextPreloadUrl]);
	useEffect(() => {
		const element = video.current;
		if (playing && clip && !isEpisodeVideoClipPlayable(clip)) {
			const nextClip = findPlayableClipAtOrAfter(timeRef.current);
			if (nextClip) {
				updateTime(nextClip.start);
				return;
			}
			setPlaying(false);
			return;
		}
		if (!element) return;
		element.playbackRate = edit.speed;
		if (playing) {
			void element.play().catch(() => {
				setError("媒体播放失败，请检查素材或重试");
				setPlaying(false);
			});
		} else element.pause();
	}, [playing, clip?.id, clip?.videoUrl, edit.speed, edit.volume]);
	useEffect(() => {
		if (!playing) return;
		let handle = 0;
		let previous = performance.now();
		const tick = (now: number) => {
			const delta = Math.min((now - previous) / 1000, 0.1);
			previous = now;
			const element = video.current;
			// ended 事件已经把播放头交给下一段；停止本轮 RAF，避免用旧素材的
			// currentTime 把刚写入的片段边界覆盖回去，导致下一段挂不上。
			if (element?.ended) return;
			let next = timeRef.current;
			if (clip?.videoUrl && element && element.readyState >= 2)
				next = Math.max(
					clip.start,
					Math.min(clip.end, clip.start + (element.currentTime - edit.sourceIn) / edit.speed),
				);
			else if (!clip) next += delta;
			if (next >= episode.duration - 1e-6) {
				updateTime(episode.duration);
				setPlaying(false);
				return;
			}
			updateTime(next);
			handle = requestAnimationFrame(tick);
		};
		handle = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(handle);
	}, [playing, clip?.id, clip?.videoUrl, edit.sourceIn, edit.speed, episode.duration]);
	useImperativeHandle(ref, () => ({ togglePlayback, stepFrames }));
	return (
		<div
			className="nle-player"
			tabIndex={0}
			aria-label="剪辑预览播放器"
			onKeyDown={(event) => {
				if (event.target !== event.currentTarget) return;
				if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
					event.preventDefault();
					stepFrames(event.key === "ArrowLeft" ? -1 : 1);
				} else if (event.key === " ") {
					event.preventDefault();
					togglePlayback();
				}
			}}
		>
			{audioClips.map((item) => (
				<EpisodeNLEAudio
					key={`${item.id}:${item.audioUrl}`}
					clip={item}
					time={time}
					playing={playing}
					onError={() => {
						setError("音频无法读取或播放");
						setPlaying(false);
					}}
				/>
			))}
			<div
				className="nle-player-stage"
				style={{ aspectRatio: episode.aspectRatio.replace(":", "/") }}
			>
				{clip?.videoUrl ? (
					<div
						className="nle-player-visual"
						style={{
							transform: `translate(${edit.x * 50}%,${-edit.y * 50}%) rotate(${edit.rotation}deg) scale(${edit.scale})`,
							opacity: edit.opacity,
							filter: `brightness(${edit.brightness ?? 1}) contrast(${edit.contrast ?? 1}) saturate(${edit.saturation ?? 1})`,
						}}
					>
						<video
							key={`${clip.id}:${clip.videoUrl}`}
							ref={video}
							src={clip.videoUrl}
							poster={clip.posterUrl}
							preload="auto"
							playsInline
							aria-label="时间轴视频"
							onLoadedMetadata={(event) => {
								event.currentTarget.currentTime = sourceTimeForClip(clip, timeRef.current);
								event.currentTarget.playbackRate = edit.speed;
								if (playing)
									void event.currentTarget.play().catch(() => {
										setError("媒体播放失败，请检查素材或重试");
										setPlaying(false);
									});
							}}
							onEnded={() => handleClipEnded(clip)}
							onError={() => {
								setError("媒体无法读取或解码");
								setPlaying(false);
							}}
						/>
						{Math.abs(temperature - 1) > 0.001 && (
							<span
								className={`nle-color-temperature ${
									temperature > 1 ? "nle-color-temperature-warm" : "nle-color-temperature-cool"
								}`}
								aria-hidden="true"
								style={{ opacity: Math.min(0.4, Math.abs(temperature - 1) * 0.6) }}
							/>
						)}
					</div>
				) : (
					<span className="text-xs text-muted-foreground">
						{atPlayableEnd
							? "已播放到最后一个可预览片段"
							: clip
								? "当前片段暂无可预览媒体"
								: "预览播放器尚未准备好"}
					</span>
				)}
				{captionGroups.map((group) => (
					<div
						key={group.position}
						className={`nle-player-captions nle-player-captions-${group.position}`}
						aria-live="off"
					>
						{group.items.map((item) => (
							<p
								key={item.id}
								style={{
									color: item.captionStyle?.color,
									fontSize: item.captionStyle?.fontSize
										? `${item.captionStyle.fontSize}px`
										: undefined,
									fontFamily: captionFontFamilyCSS(item.captionStyle?.fontFamily),
									WebkitTextStroke: item.captionStyle?.strokeWidth
										? `${item.captionStyle.strokeWidth}px ${
												item.captionStyle.strokeColor ?? "#000000"
											}`
										: undefined,
									backgroundColor: captionBackgroundCSS(
										item.captionStyle?.backgroundColor,
										item.captionStyle?.backgroundOpacity,
									),
								}}
							>
								{item.content}
							</p>
						))}
					</div>
				))}
				{error && (
					<div className="nle-player-error" role="alert">
						<strong>预览播放失败</strong>
						<p>{error}</p>
						<button type="button" className="nle-command" onClick={retry}>
							重试
						</button>
					</div>
				)}
			</div>
			<div className="nle-player-controls">
				<button
					type="button"
					className="nle-icon"
					aria-label="回到开头"
					title="回到开头"
					onClick={() => seek(0)}
				>
					<SkipBack size={16} />
				</button>
				<button
					type="button"
					className="nle-icon"
					aria-label={playing ? "暂停时间轴" : "播放时间轴"}
					aria-keyshortcuts="Space"
					title={playing ? "暂停" : "播放"}
					onClick={togglePlayback}
				>
					{playing ? <Pause size={18} /> : <Play size={18} />}
				</button>
				<button
					type="button"
					className="nle-icon"
					aria-label="上一帧"
					aria-keyshortcuts="ArrowLeft"
					title="上一帧（←）"
					onClick={() => stepFrames(-1)}
				>
					<ChevronLeft size={16} />
				</button>
				<button
					type="button"
					className="nle-icon"
					aria-label="下一帧"
					aria-keyshortcuts="ArrowRight"
					title="下一帧（→）"
					onClick={() => stepFrames(1)}
				>
					<ChevronRight size={16} />
				</button>
				<span className="font-mono text-xs">
					{formatFrameTime(time)} / {formatFrameTime(episode.duration)}
				</span>
			</div>
			<input
				type="range"
				className="w-full"
				aria-label="时间轴播放位置"
				min="0"
				max={episode.duration}
				step={1 / 30}
				value={time}
				onChange={(event) => seek(event.target.valueAsNumber)}
			/>
		</div>
	);
});
