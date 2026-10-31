import type { Episode, TimelineCaptionStyle, TimelineClip } from "./sample";
import { defaultClipEdit, frameTime, replaceNLEClip } from "./nle-editing";

export type NLEEditProposalId =
	| "unify-caption-style"
	| "remove-empty-captions"
	| "tighten-caption-pauses"
	| "normalize-audio-fades"
	| "duck-music-under-voice"
	| "trim-long-video-shots";

const defaultAudioFadeSeconds = 0.12;
const duckedMusicVolume = 0.35;
const defaultMaxVideoShotSeconds = 4;
const minVideoShotSeconds = 1;
const maxVideoShotSeconds = 10;

export interface NLEEditPlanOptions {
	maxShotSeconds?: number;
}

export interface NLEEditProposal {
	id: NLEEditProposalId;
	label: string;
	description: string;
	start: number;
	end: number;
	/** Optional model explanation for why this proposal was selected. */
	reason?: string;
}

function normalizedMaxShotSeconds(value?: number): number {
	if (value === undefined || !Number.isFinite(value)) return defaultMaxVideoShotSeconds;
	return Math.min(maxVideoShotSeconds, Math.max(minVideoShotSeconds, value));
}

const defaultCaptionStyle: TimelineCaptionStyle = {
	fontSize: 42,
	color: "#ffffff",
	position: "bottom",
	fontFamily: "microsoft-yahei",
	strokeWidth: 2,
	strokeColor: "#000000",
};

function captionTracks(episode: Episode): Episode["tracks"] {
	return episode.tracks.filter((track) => track.type === "caption");
}

function captionClips(episode: Episode): TimelineClip[] {
	return captionTracks(episode).flatMap((track) => track.clips);
}

function audioClips(episode: Episode): TimelineClip[] {
	return episode.tracks
		.filter((track) => track.type === "voiceover" || track.type === "music")
		.flatMap((track) => track.clips);
}

function musicClips(episode: Episode): TimelineClip[] {
	return episode.tracks.filter((track) => track.type === "music").flatMap((track) => track.clips);
}

function voiceoverClips(episode: Episode): TimelineClip[] {
	return episode.tracks
		.filter((track) => track.type === "voiceover")
		.flatMap((track) => track.clips);
}

function videoClips(episode: Episode): TimelineClip[] {
	return episode.tracks.filter((track) => track.type === "video").flatMap((track) => track.clips);
}

function needsVideoTrim(clip: TimelineClip, maxShotSeconds = defaultMaxVideoShotSeconds): boolean {
	return clip.end - clip.start > maxShotSeconds + 1 / 30;
}

function clipsOverlap(
	first: Pick<TimelineClip, "start" | "end">,
	second: Pick<TimelineClip, "start" | "end">,
) {
	return first.start < second.end && second.start < first.end;
}

function needsMusicDuck(music: TimelineClip, voiceovers: TimelineClip[]): boolean {
	const volume = music.edit?.volume ?? 1;
	return (
		volume > duckedMusicVolume + 0.001 &&
		voiceovers.some((voiceover) => clipsOverlap(music, voiceover))
	);
}

function audioFadeTarget(clip: TimelineClip): number {
	return Math.min(defaultAudioFadeSeconds, Math.max(0, clip.end - clip.start) / 2);
}

function needsAudioFade(clip: TimelineClip): boolean {
	const target = audioFadeTarget(clip);
	return (
		Math.abs((clip.edit?.fadeIn ?? 0) - target) > 0.001 ||
		Math.abs((clip.edit?.fadeOut ?? 0) - target) > 0.001
	);
}

function styleKey(style?: TimelineCaptionStyle): string {
	return JSON.stringify(style ?? {});
}

function targetCaptionStyle(clips: TimelineClip[]): TimelineCaptionStyle {
	return clips.find((clip) => clip.captionStyle)?.captionStyle ?? defaultCaptionStyle;
}

function clipRange(clips: TimelineClip[]): Pick<NLEEditProposal, "start" | "end"> {
	if (clips.length === 0) return { start: 0, end: 0 };
	return {
		start: Math.min(...clips.map((clip) => clip.start)),
		end: Math.max(...clips.map((clip) => clip.end)),
	};
}

function pauseTightening(episode: Episode): {
	shifts: Map<string, number>;
	tightenedCount: number;
} {
	const shifts = new Map<string, number>();
	let tightenedCount = 0;
	for (const track of captionTracks(episode)) {
		const clips = track.clips
			.filter((clip) => clip.content.trim() && clip.end > clip.start)
			.sort((first, second) => first.start - second.start);
		let trackTightenedCount = 0;
		for (const [index, clip] of clips.entries()) {
			const previous = clips[index - 1];
			const previousShift = previous ? (shifts.get(previous.id) ?? 0) : 0;
			let shift = previousShift;
			if (previous && trackTightenedCount < 3) {
				const gap = clip.start - (previous.end + previousShift);
				if (gap > 1) {
					shift = previousShift + Math.min(0.4, gap - 0.5);
					trackTightenedCount += 1;
					tightenedCount += 1;
				}
			}
			shifts.set(clip.id, shift);
		}
	}
	return { shifts, tightenedCount };
}

export function suggestNLEEditPlan(
	episode: Episode,
	prompt = "",
	options: NLEEditPlanOptions = {},
): NLEEditProposal[] {
	const maxShotSeconds = normalizedMaxShotSeconds(options.maxShotSeconds);
	const clips = captionClips(episode);
	const proposals: NLEEditProposal[] = [];
	const firstStyle = clips.find((clip) => clip.captionStyle)?.captionStyle;
	const hasExplicitStyle = clips.some((clip) => clip.captionStyle);

	if (
		clips.length >= 2 &&
		hasExplicitStyle &&
		(firstStyle === undefined ||
			clips.some((clip) => styleKey(clip.captionStyle) !== styleKey(firstStyle)))
	) {
		proposals.push({
			id: "unify-caption-style",
			label: "统一字幕样式",
			description: `将 ${clips.length} 条字幕统一为同一字号、颜色、位置和描边`,
			...clipRange(clips),
		});
	}

	const emptyClips = clips.filter((clip) => !clip.content.trim());
	if (emptyClips.length > 0) {
		proposals.push({
			id: "remove-empty-captions",
			label: "删除空字幕",
			description: `移除 ${emptyClips.length} 条没有文字的字幕片段`,
			...clipRange(emptyClips),
		});
	}

	const { tightenedCount } = pauseTightening(episode);
	if (tightenedCount > 0) {
		proposals.push({
			id: "tighten-caption-pauses",
			label: "压缩字幕停顿",
			description: `压缩 ${tightenedCount} 处超过 1 秒的字幕停顿，每处最多 0.4 秒`,
			...clipRange(clips.filter((clip) => clip.content.trim())),
		});
	}

	const fades = audioClips(episode);
	const fadeCount = fades.filter(needsAudioFade).length;
	if (fadeCount > 0) {
		proposals.push({
			id: "normalize-audio-fades",
			label: "统一音频淡入淡出",
			description: `为 ${fadeCount} 个音频片段统一设置 ${defaultAudioFadeSeconds} 秒淡入淡出，减少首尾爆音`,
			...clipRange(fades),
		});
	}

	const voiceovers = voiceoverClips(episode);
	const musicToDuck = musicClips(episode).filter((music) => needsMusicDuck(music, voiceovers));
	if (musicToDuck.length > 0) {
		proposals.push({
			id: "duck-music-under-voice",
			label: "旁白自动闪避",
			description: `将 ${musicToDuck.length} 个与旁白重叠的音乐片段音量降到 ${duckedMusicVolume}`,
			...clipRange(musicToDuck),
		});
	}

	const longShots = videoClips(episode).filter((clip) => needsVideoTrim(clip, maxShotSeconds));
	if (longShots.length > 0) {
		proposals.push({
			id: "trim-long-video-shots",
			label: "压缩长镜头",
			description: `将 ${longShots.length} 个超过 ${maxShotSeconds} 秒的镜头裁到 ${maxShotSeconds} 秒，保留镜头起点`,
			...clipRange(longShots),
		});
	}

	const query = prompt.trim().toLowerCase();
	if (!query) return proposals;
	const matchedIds = new Set<NLEEditProposalId>();
	const mentionsAudio =
		query.includes("音频") ||
		query.includes("声音") ||
		query.includes("淡入") ||
		query.includes("淡出") ||
		query.includes("爆音");
	const mentionsCaption =
		query.includes("字幕") ||
		query.includes("样式") ||
		query.includes("字体") ||
		query.includes("颜色");
	if (
		query.includes("旁白") ||
		query.includes("闪避") ||
		query.includes("压低") ||
		query.includes("背景音乐")
	) {
		matchedIds.add("duck-music-under-voice");
	}
	if (mentionsAudio) matchedIds.add("normalize-audio-fades");
	if (query.includes("空")) matchedIds.add("remove-empty-captions");
	if (mentionsCaption || (query.includes("统一") && !mentionsAudio)) {
		matchedIds.add("unify-caption-style");
	}
	if (query.includes("镜头") || query.includes("长镜头") || query.includes("拖沓")) {
		matchedIds.add("trim-long-video-shots");
	}
	if (query.includes("停顿") || query.includes("紧凑") || query.includes("节奏")) {
		matchedIds.add("tighten-caption-pauses");
	}
	return matchedIds.size === 0
		? proposals
		: proposals.filter((proposal) => matchedIds.has(proposal.id));
}

export function applyNLEEditProposal(
	episode: Episode,
	id: NLEEditProposalId,
	options: NLEEditPlanOptions = {},
): Episode {
	if (id === "trim-long-video-shots") {
		const maxShotSeconds = normalizedMaxShotSeconds(options.maxShotSeconds);
		let next = episode;
		for (const clip of videoClips(episode)) {
			if (!needsVideoTrim(clip, maxShotSeconds)) continue;
			const current = videoClips(next).find((candidate) => candidate.id === clip.id);
			if (!current) continue;
			next = replaceNLEClip(next, current.id, {
				end: frameTime(current.start + maxShotSeconds),
			});
		}
		return next;
	}

	if (id === "duck-music-under-voice") {
		const voiceovers = voiceoverClips(episode);
		let changed = false;
		const tracks = episode.tracks.map((track) => {
			if (track.type !== "music") return track;
			let trackChanged = false;
			const clips = track.clips.map((clip) => {
				if (!needsMusicDuck(clip, voiceovers)) return clip;
				const volume = Math.min(clip.edit?.volume ?? 1, duckedMusicVolume);
				if (Math.abs((clip.edit?.volume ?? 1) - volume) <= 0.001) return clip;
				trackChanged = true;
				return {
					...clip,
					edit: {
						...defaultClipEdit,
						...clip.edit,
						volume,
					},
				};
			});
			if (!trackChanged) return track;
			changed = true;
			return { ...track, clips };
		});
		return changed ? { ...episode, editVersion: 1, tracks } : episode;
	}

	if (id === "normalize-audio-fades") {
		let changed = false;
		const nextTracks = episode.tracks.map((track) => {
			if (track.type !== "voiceover" && track.type !== "music") return track;
			let trackChanged = false;
			const clips = track.clips.map((clip) => {
				if (!needsAudioFade(clip)) return clip;
				trackChanged = true;
				const fade = audioFadeTarget(clip);
				return {
					...clip,
					edit: {
						...defaultClipEdit,
						...clip.edit,
						fadeIn: fade,
						fadeOut: fade,
					},
				};
			});
			if (!trackChanged) return track;
			changed = true;
			return { ...track, clips };
		});
		return changed ? { ...episode, tracks: nextTracks } : episode;
	}

	const tracks = captionTracks(episode);
	if (tracks.length === 0) return episode;
	const trackIds = new Set(tracks.map((track) => track.id));

	if (id === "remove-empty-captions") {
		let changed = false;
		const nextTracks = episode.tracks.map((track) => {
			if (!trackIds.has(track.id)) return track;
			const clips = track.clips.filter((clip) => clip.content.trim());
			if (clips.length === track.clips.length) return track;
			changed = true;
			return { ...track, clips };
		});
		return changed ? { ...episode, tracks: nextTracks } : episode;
	}

	if (id === "unify-caption-style") {
		const style = targetCaptionStyle(captionClips(episode));
		return {
			...episode,
			tracks: episode.tracks.map((track) =>
				trackIds.has(track.id)
					? {
							...track,
							clips: track.clips.map((clip) => ({ ...clip, captionStyle: { ...style } })),
						}
					: track,
			),
		};
	}

	const { shifts, tightenedCount } = pauseTightening(episode);
	if (tightenedCount === 0) return episode;
	return {
		...episode,
		tracks: episode.tracks.map((track) =>
			trackIds.has(track.id)
				? {
						...track,
						clips: track.clips.map((clip) => {
							const shift = shifts.get(clip.id) ?? 0;
							return shift === 0
								? clip
								: { ...clip, start: clip.start - shift, end: clip.end - shift };
						}),
					}
				: track,
		),
	};
}
