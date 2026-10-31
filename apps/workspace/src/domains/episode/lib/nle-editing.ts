import type {
	Episode,
	TimelineCaptionStyle,
	TimelineClip,
	TimelineClipEdit,
	TimelineTrackType,
} from "./sample";

export const NLE_FPS = 30;
export const frameTime = (seconds: number) => Math.round(seconds * NLE_FPS) / NLE_FPS;
export const defaultClipEdit: TimelineClipEdit = {
	sourceIn: 0,
	speed: 1,
	volume: 1,
	fadeIn: 0,
	fadeOut: 0,
	x: 0,
	y: 0,
	scale: 1,
	rotation: 0,
	opacity: 1,
	brightness: 1,
	contrast: 1,
	saturation: 1,
	temperature: 1,
};

export function sourceTimeForClip(clip: TimelineClip, timelineTime: number) {
	const edit = { ...defaultClipEdit, ...clip.edit };
	return (
		edit.sourceIn +
		Math.max(0, Math.min(timelineTime - clip.start, clip.end - clip.start)) * edit.speed
	);
}

/** Volume envelope at a clip-local time; used by preview and mirrored by FFmpeg afade. */
export function nleFadeGain(
	volume: number,
	localTime: number,
	duration: number,
	fadeIn = 0,
	fadeOut = 0,
) {
	const time = Math.max(0, Math.min(localTime, Math.max(0, duration)));
	const inFactor = fadeIn > 0 ? Math.max(0, Math.min(1, time / fadeIn)) : 1;
	const outFactor = fadeOut > 0 ? Math.max(0, Math.min(1, (duration - time) / fadeOut)) : 1;
	return Math.max(0, volume) * Math.min(inFactor, outFactor);
}

export function validateClipEdit(clip: TimelineClip, sourceDuration?: number) {
	const edit = { ...defaultClipEdit, ...clip.edit };
	if (![clip.start, clip.end, ...Object.values(edit)].every(Number.isFinite))
		throw new Error("参数必须是有效数字");
	if (clip.start < 0 || clip.end - clip.start < 1 / NLE_FPS - 1e-6)
		throw new Error("片段时长至少为一帧，开始时间不能为负数");
	if (
		edit.sourceIn < 0 ||
		edit.speed < 0.25 ||
		edit.speed > 4 ||
		edit.volume < 0 ||
		edit.volume > 2 ||
		(edit.fadeIn ?? 0) < 0 ||
		(edit.fadeOut ?? 0) < 0 ||
		(edit.fadeIn ?? 0) + (edit.fadeOut ?? 0) > clip.end - clip.start + 1e-6 ||
		edit.scale < 0.1 ||
		edit.scale > 3 ||
		Math.abs(edit.x) > 1 ||
		Math.abs(edit.y) > 1 ||
		Math.abs(edit.rotation) > 180 ||
		edit.opacity < 0 ||
		edit.opacity > 1 ||
		(edit.brightness ?? 1) < 0.1 ||
		(edit.brightness ?? 1) > 2 ||
		(edit.contrast ?? 1) < 0.1 ||
		(edit.contrast ?? 1) > 2 ||
		(edit.saturation ?? 1) < 0.1 ||
		(edit.saturation ?? 1) > 2 ||
		(edit.temperature ?? 1) < 0.5 ||
		(edit.temperature ?? 1) > 1.5
	)
		throw new Error("片段参数超出有效范围");
	if (
		sourceDuration &&
		edit.sourceIn + (clip.end - clip.start) * edit.speed > sourceDuration + 1 / NLE_FPS
	)
		throw new Error("取用范围超出素材时长");
	return edit;
}

export function replaceNLEClip(
	episode: Episode,
	id: string,
	patch: Partial<TimelineClip>,
	sourceDuration?: number,
): Episode {
	let found = false;
	const tracks = episode.tracks.map((track) => {
		const previous = track.clips.find((clip) => clip.id === id);
		if (!previous) return track;
		found = true;
		const next = { ...previous, ...patch };
		next.start = frameTime(next.start);
		next.end = frameTime(next.end);
		validateClipEdit(next, sourceDuration);
		const delta = next.end - previous.end;
		return {
			...track,
			clips: track.clips.map((clip) =>
				clip.id === id
					? next
					: track.type === "video" && clip.start >= previous.end
						? { ...clip, start: frameTime(clip.start + delta), end: frameTime(clip.end + delta) }
						: clip,
			),
		};
	});
	if (!found) throw new Error("片段不存在");
	return { ...episode, editVersion: 1, tracks, duration: timelineDuration(tracks) };
}

/** Restores a clip to its full source duration at speed 1, keeping its timeline start. */
export function restoreNLEClipSource(
	episode: Episode,
	id: string,
	sourceDuration: number,
): Episode {
	if (!Number.isFinite(sourceDuration) || sourceDuration <= 0) {
		throw new Error("素材原始时长无效");
	}
	const clip = episode.tracks.flatMap((track) => track.clips).find((item) => item.id === id);
	if (!clip) throw new Error("片段不存在");
	return replaceNLEClip(
		episode,
		id,
		{
			end: frameTime(clip.start + sourceDuration),
			edit: { ...defaultClipEdit, ...clip.edit, sourceIn: 0, speed: 1 },
		},
		sourceDuration,
	);
}

/**
 * Reorders a video clip and re-flows the video track so the timeline stays
 * contiguous. Other tracks keep their absolute times.
 */
export function moveNLEClip(episode: Episode, id: string, targetIndex: number): Episode {
	const track = episode.tracks.find(
		(candidate) => candidate.type === "video" && candidate.clips.some((clip) => clip.id === id),
	);
	if (!track) throw new Error("片段不存在");
	const from = track.clips.findIndex((clip) => clip.id === id);
	const to = Math.max(0, Math.min(Math.trunc(targetIndex), track.clips.length - 1));
	if (from === to) return episode;
	const clips = [...track.clips];
	const [moved] = clips.splice(from, 1);
	clips.splice(to, 0, moved);
	let cursor = 0;
	const reflowed = clips.map((clip) => {
		const duration = frameTime(clip.end - clip.start);
		const next = {
			...clip,
			start: frameTime(cursor),
			end: frameTime(cursor + duration),
		};
		cursor = next.end;
		return next;
	});
	const tracks = episode.tracks.map((candidate) =>
		candidate === track ? { ...candidate, clips: reflowed } : candidate,
	);
	return { ...episode, editVersion: 1, tracks, duration: timelineDuration(tracks) };
}

/**
 * Moves a non-video clip to an absolute start time while keeping its duration.
 * Captions and audio keep absolute placement; the video track stays reorder-only.
 */
export function slideNLEClip(episode: Episode, id: string, start: number): Episode {
	const track = episode.tracks.find((candidate) => candidate.clips.some((clip) => clip.id === id));
	if (!track) throw new Error("片段不存在");
	if (track.type === "video") throw new Error("视频轨请使用拖拽排序");
	const clip = track.clips.find((candidate) => candidate.id === id);
	if (!clip) throw new Error("片段不存在");
	const duration = frameTime(clip.end - clip.start);
	const maxStart = Math.max(0, episode.duration - duration);
	const nextStart = frameTime(Math.max(0, Math.min(start, maxStart)));
	if (nextStart === clip.start) return episode;
	const nextEnd = frameTime(nextStart + duration);
	const tracks = episode.tracks.map((candidate) =>
		candidate === track
			? {
					...candidate,
					clips: candidate.clips.map((item) =>
						item.id === id ? { ...item, start: nextStart, end: nextEnd } : item,
					),
				}
			: candidate,
	);
	return { ...episode, editVersion: 1, tracks, duration: timelineDuration(tracks) };
}

/**
 * Moves a clip to another track of the same family while preserving its timing.
 * Captions can move between caption tracks; voiceover/music can move between
 * audio tracks; video clips can move between video tracks as sequential lanes.
 * Video transfer never changes the clip's absolute time, and the target lane
 * must be free at that interval so preview/export remain unambiguous.
 */
export function moveNLEClipToTrack(
	episode: Episode,
	id: string,
	targetTrackId: string,
	start?: number,
): Episode {
	const source = episode.tracks.find((track) => track.clips.some((clip) => clip.id === id));
	const target = episode.tracks.find((track) => track.id === targetTrackId);
	if (!source) throw new Error("片段不存在");
	if (!target) throw new Error("目标轨道不存在");
	const sourceIsVideo = source.type === "video";
	const sourceIsAudio = source.type === "voiceover" || source.type === "music";
	const targetIsAudio = target.type === "voiceover" || target.type === "music";
	if (sourceIsVideo) {
		if (target.type !== "video") throw new Error("仅支持视频片段跨视频轨移动");
	} else if (source.type === "caption") {
		if (target.type !== "caption") throw new Error("仅支持字幕片段跨字幕轨移动");
	} else if (sourceIsAudio) {
		if (!targetIsAudio) throw new Error("仅支持音频片段跨音轨移动");
	} else {
		throw new Error("该类型片段不支持跨轨移动");
	}
	if (source.id === target.id) {
		return start === undefined || sourceIsVideo ? episode : slideNLEClip(episode, id, start);
	}
	const clip = source.clips.find((candidate) => candidate.id === id);
	if (!clip) throw new Error("片段不存在");
	let moved: TimelineClip;
	if (sourceIsVideo) {
		const overlaps = target.clips.some(
			(candidate) =>
				candidate.id !== id &&
				candidate.start < clip.end - 1e-6 &&
				candidate.end > clip.start + 1e-6,
		);
		if (overlaps) throw new Error("目标视频轨在该时间段已有片段");
		moved = { ...clip };
	} else {
		const duration = frameTime(clip.end - clip.start);
		const nextStart = frameTime(
			Math.max(0, Math.min(start ?? clip.start, Math.max(0, episode.duration - duration))),
		);
		moved = { ...clip, start: nextStart, end: frameTime(nextStart + duration) };
	}
	const tracks = episode.tracks.map((track) => {
		if (track.id === source.id) {
			return { ...track, clips: track.clips.filter((candidate) => candidate.id !== id) };
		}
		if (track.id === target.id) {
			return { ...track, clips: [...track.clips, moved].sort((a, b) => a.start - b.start) };
		}
		return track;
	});
	return { ...episode, editVersion: 1, tracks, duration: timelineDuration(tracks) };
}

/**
 * Trims a non-video clip in place. Unlike replaceNLEClip this never ripples
 * the video track, so caption and audio edits stay independent of picture.
 */
export function trimNLEClip(
	episode: Episode,
	id: string,
	edge: "start" | "end",
	time: number,
): Episode {
	const track = episode.tracks.find((candidate) => candidate.clips.some((clip) => clip.id === id));
	if (!track) throw new Error("片段不存在");
	if (track.type === "video") throw new Error("视频轨请使用两侧裁剪");
	const clip = track.clips.find((candidate) => candidate.id === id);
	if (!clip) throw new Error("片段不存在");
	const nextTime = frameTime(time);
	let next: TimelineClip;
	if (edge === "start") {
		if (nextTime < 0 || nextTime >= clip.end - 1 / NLE_FPS) {
			throw new Error("片段时长至少为一帧");
		}
		if (nextTime === clip.start) return episode;
		const delta = frameTime(nextTime - clip.start);
		const isAudioTrack = track.type === "voiceover" || track.type === "music";
		const nextEdit = isAudioTrack
			? {
					...defaultClipEdit,
					...clip.edit,
					sourceIn: frameTime(Math.max(0, (clip.edit?.sourceIn ?? 0) + delta)),
				}
			: clip.edit;
		next = { ...clip, start: nextTime, edit: nextEdit };
	} else {
		if (nextTime <= clip.start || nextTime > episode.duration) {
			throw new Error("片段时长至少为一帧");
		}
		if (nextTime === clip.end) return episode;
		next = { ...clip, end: nextTime };
	}
	validateClipEdit(next);
	const tracks = episode.tracks.map((candidate) =>
		candidate === track
			? {
					...candidate,
					clips: candidate.clips.map((item) => (item.id === id ? next : item)),
				}
			: candidate,
	);
	return { ...episode, editVersion: 1, tracks, duration: timelineDuration(tracks) };
}

export function timelineDuration(tracks: Episode["tracks"]) {
	return Math.max(
		1 / NLE_FPS,
		...tracks.flatMap((track) =>
			track.clips
				.filter(
					(clip) =>
						track.type === "video" || track.type === "caption" || clip.videoUrl || clip.audioUrl,
				)
				.map((clip) => clip.end),
		),
	);
}

export function addNLEClip(
	episode: Episode,
	type: "caption" | "voiceover" | "music",
	clip: TimelineClip,
	trackId?: string,
): Episode {
	validateClipEdit(clip);
	const existing = trackId
		? episode.tracks.find((track) => track.id === trackId && track.type === type)
		: episode.tracks.find((track) => track.type === type);
	if (trackId && !existing) throw new Error("目标轨道不存在");
	const nextClip =
		type === "caption" && !clip.captionStyle ? withInheritedCaptionStyle(clip, existing) : clip;
	const tracks = existing
		? episode.tracks.map((track) =>
				track === existing ? { ...track, clips: [...track.clips, nextClip] } : track,
			)
		: [
				...episode.tracks,
				{
					id: `track-${type}`,
					type,
					label: type === "caption" ? "字幕" : type === "music" ? "音乐" : "旁白",
					clips: [nextClip],
				},
			];
	return { ...episode, editVersion: 1, tracks, duration: timelineDuration(tracks) };
}

function withInheritedCaptionStyle(
	clip: TimelineClip,
	track: Episode["tracks"][number] | undefined,
): TimelineClip {
	if (track?.captionStyle) return { ...clip, captionStyle: { ...track.captionStyle } };
	for (let index = (track?.clips.length ?? 0) - 1; index >= 0; index -= 1) {
		const style = track?.clips[index]?.captionStyle;
		if (style) return { ...clip, captionStyle: { ...style } };
	}
	return clip;
}

/**
 * Creates an independent caption track so bilingual or alternate subtitle
 * versions can live on separate lanes without changing any clip shape.
 */
export function addCaptionTrack(
	episode: Episode,
	language = "",
	captionStyle?: TimelineCaptionStyle,
): { episode: Episode; trackId: string } {
	const { index, trackId } = nextCaptionTrackIdentity(episode);
	const normalizedLanguage = language.trim();
	const track = {
		id: trackId,
		type: "caption" as const,
		label: `字幕 ${index}`,
		...(normalizedLanguage ? { language: normalizedLanguage } : {}),
		...(captionStyle ? { captionStyle: { ...captionStyle } } : {}),
		clips: [],
	};
	const tracks = [...episode.tracks, track];
	return {
		episode: { ...episode, editVersion: 1, tracks, duration: timelineDuration(tracks) },
		trackId,
	};
}

function nextCaptionTrackIdentity(episode: Episode): { index: number; trackId: string } {
	const captionCount = episode.tracks.filter((track) => track.type === "caption").length;
	let index = captionCount + 1;
	let trackId = `track-caption-${index}`;
	while (episode.tracks.some((track) => track.id === trackId)) {
		index += 1;
		trackId = `track-caption-${index}`;
	}
	return { index, trackId };
}

/**
 * Creates an empty sequential video lane. Clips can be dragged onto it later;
 * it deliberately does not introduce overlay/PIP semantics.
 */
export function addVideoTrack(episode: Episode): { episode: Episode; trackId: string } {
	const videoCount = episode.tracks.filter((track) => track.type === "video").length;
	let index = videoCount + 1;
	let trackId = `track-video-${index}`;
	while (episode.tracks.some((track) => track.id === trackId)) {
		index += 1;
		trackId = `track-video-${index}`;
	}
	const insertAt = episode.tracks.reduce(
		(last, track, trackIndex) => (track.type === "video" ? trackIndex + 1 : last),
		0,
	);
	const tracks = [
		...episode.tracks.slice(0, insertAt),
		{ id: trackId, type: "video" as const, label: `视频 ${index}`, clips: [] },
		...episode.tracks.slice(insertAt),
	];
	return {
		episode: { ...episode, editVersion: 1, tracks, duration: timelineDuration(tracks) },
		trackId,
	};
}

/**
 * Duplicates a caption track with fresh clip ids. Timing, text, status, style,
 * language and order are preserved so the copy can be edited as an alternate
 * language version without retyping the source cues.
 */
export function duplicateCaptionTrack(
	episode: Episode,
	trackId: string,
): { episode: Episode; trackId: string } {
	const sourceIndex = episode.tracks.findIndex((track) => track.id === trackId);
	const source = episode.tracks[sourceIndex];
	if (!source) throw new Error("轨道不存在");
	if (source.type !== "caption") throw new Error("仅字幕轨支持复制");
	const { index, trackId: nextTrackId } = nextCaptionTrackIdentity(episode);
	const usedClipIds = new Set(
		episode.tracks.flatMap((track) => track.clips.map((clip) => clip.id)),
	);
	const copy = {
		...source,
		id: nextTrackId,
		label: `字幕 ${index}`,
		clips: source.clips.map((clip) => ({
			...clip,
			id: nextClipCopyId(clip.id, usedClipIds),
			...(clip.edit ? { edit: { ...clip.edit } } : {}),
			...(clip.captionStyle ? { captionStyle: { ...clip.captionStyle } } : {}),
		})),
	};
	const tracks = [...episode.tracks];
	tracks.splice(sourceIndex + 1, 0, copy);
	return {
		episode: { ...episode, editVersion: 1, tracks, duration: timelineDuration(tracks) },
		trackId: nextTrackId,
	};
}

function nextClipCopyId(id: string, usedClipIds: Set<string>): string {
	let copyId = `${id}-copy`;
	let suffix = 2;
	while (usedClipIds.has(copyId)) {
		copyId = `${id}-copy-${suffix}`;
		suffix += 1;
	}
	usedClipIds.add(copyId);
	return copyId;
}

/**
 * Adds an optional language marker to a caption track. The marker is metadata
 * only and never changes clip timing, style, or the rendered subtitle text.
 */
export function setCaptionTrackLanguage(
	episode: Episode,
	trackId: string,
	language: string,
): Episode {
	const track = episode.tracks.find((candidate) => candidate.id === trackId);
	if (!track) throw new Error("轨道不存在");
	if (track.type !== "caption") throw new Error("仅字幕轨支持语言标记");
	const nextLanguage = language.trim();
	if ((track.language ?? "") === nextLanguage) return episode;
	const tracks = episode.tracks.map((candidate) =>
		candidate.id === trackId
			? {
					...candidate,
					...(nextLanguage ? { language: nextLanguage } : { language: undefined }),
				}
			: candidate,
	);
	return { ...episode, editVersion: 1, tracks, duration: timelineDuration(tracks) };
}

/**
 * Sets the optional style used by future captions on a caption track. It works
 * on an empty track, unlike applying a style to existing clips, and leaves all
 * existing cue styles untouched.
 */
export function setCaptionTrackDefaultStyle(
	episode: Episode,
	trackId: string,
	captionStyle?: TimelineCaptionStyle,
): Episode {
	const track = episode.tracks.find((candidate) => candidate.id === trackId);
	if (!track) throw new Error("轨道不存在");
	if (track.type !== "caption") throw new Error("仅字幕轨支持样式");
	if (sameCaptionStyle(track.captionStyle, captionStyle)) return episode;
	const tracks = episode.tracks.map((candidate) =>
		candidate.id === trackId
			? {
					...candidate,
					...(captionStyle ? { captionStyle: { ...captionStyle } } : { captionStyle: undefined }),
				}
			: candidate,
	);
	return { ...episode, editVersion: 1, tracks, duration: timelineDuration(tracks) };
}

/**
 * Applies one caption style to every caption on a track. This is the batch
 * counterpart of the per-caption preset controls and keeps timing/text intact.
 * The same style becomes the track default for captions added later.
 */
export function applyCaptionStyleToTrack(
	episode: Episode,
	trackId: string,
	captionStyle?: TimelineCaptionStyle,
): Episode {
	const track = episode.tracks.find((candidate) => candidate.id === trackId);
	if (!track) throw new Error("轨道不存在");
	if (track.type !== "caption") throw new Error("仅字幕轨支持样式");
	const styled = styleCaptionClips(track.clips, captionStyle);
	if (!styled.changed && sameCaptionStyle(track.captionStyle, captionStyle)) return episode;
	const tracks = episode.tracks.map((candidate) =>
		candidate.id === trackId
			? {
					...candidate,
					clips: styled.clips,
					...(captionStyle ? { captionStyle: { ...captionStyle } } : { captionStyle: undefined }),
				}
			: candidate,
	);
	return { ...episode, editVersion: 1, tracks, duration: timelineDuration(tracks) };
}

/**
 * Applies one caption style to every caption track carrying the same language.
 * It keeps each cue's text and timing, and leaves other languages untouched.
 * Matching tracks also store the style as their default for later captions.
 */
export function applyCaptionStyleToLanguage(
	episode: Episode,
	language: string,
	captionStyle?: TimelineCaptionStyle,
): Episode {
	const targetLanguage = language.trim();
	if (!targetLanguage) throw new Error("请先设置字幕轨语言");
	let changed = false;
	const tracks = episode.tracks.map((track) => {
		if (track.type !== "caption" || (track.language ?? "").trim() !== targetLanguage) {
			return track;
		}
		const styled = styleCaptionClips(track.clips, captionStyle);
		const defaultChanged = !sameCaptionStyle(track.captionStyle, captionStyle);
		if (!styled.changed && !defaultChanged) return track;
		changed = true;
		return {
			...track,
			clips: styled.clips,
			...(captionStyle ? { captionStyle: { ...captionStyle } } : { captionStyle: undefined }),
		};
	});
	if (!changed) return episode;
	return { ...episode, editVersion: 1, tracks, duration: timelineDuration(tracks) };
}

function styleCaptionClips(
	clips: TimelineClip[],
	captionStyle?: TimelineCaptionStyle,
): { clips: TimelineClip[]; changed: boolean } {
	let changed = false;
	const next = clips.map((clip) => {
		if (sameCaptionStyle(clip.captionStyle, captionStyle)) {
			return clip;
		}
		changed = true;
		return {
			...clip,
			...(captionStyle ? { captionStyle: { ...captionStyle } } : { captionStyle: undefined }),
		};
	});
	return { clips: next, changed };
}

function sameCaptionStyle(left?: TimelineCaptionStyle, right?: TimelineCaptionStyle): boolean {
	return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

export function removeNLEClip(episode: Episode, id: string): Episode {
	const track = episode.tracks.find((candidate) => candidate.clips.some((clip) => clip.id === id));
	if (!track) throw new Error("片段不存在");
	let nextClips = track.clips.filter((clip) => clip.id !== id);
	if (track.type === "video") {
		let cursor = 0;
		nextClips = nextClips.map((clip) => {
			const duration = frameTime(clip.end - clip.start);
			const start = cursor;
			const end = frameTime(start + duration);
			cursor = end;
			return { ...clip, start, end };
		});
	}
	const tracks = episode.tracks.map((candidate) =>
		candidate.id === track.id ? { ...candidate, clips: nextClips } : candidate,
	);
	return { ...episode, editVersion: 1, tracks, duration: timelineDuration(tracks) };
}

/** Duplicates a clip with a fresh id; video copies ripple the video track. */
export function duplicateNLEClip(
	episode: Episode,
	id: string,
): { episode: Episode; newId: string } {
	const track = episode.tracks.find((candidate) => candidate.clips.some((clip) => clip.id === id));
	const clip = track?.clips.find((candidate) => candidate.id === id);
	if (!track || !clip) throw new Error("片段不存在");
	const usedClipIds = new Set(
		episode.tracks.flatMap((track) => track.clips.map((clip) => clip.id)),
	);
	const newId = nextClipCopyId(id, usedClipIds);
	const duration = frameTime(clip.end - clip.start);
	const copy: TimelineClip = { ...clip, id: newId, title: `${clip.title} 副本` };
	let nextClips: TimelineClip[];
	if (track.type === "video") {
		const insertAt = track.clips.findIndex((candidate) => candidate.id === id) + 1;
		nextClips = [
			...track.clips.slice(0, insertAt),
			{ ...copy, start: clip.end, end: frameTime(clip.end + duration) },
			...track.clips.slice(insertAt),
		];
		let cursor = 0;
		nextClips = nextClips.map((item) => {
			const itemDuration = frameTime(item.end - item.start);
			const start = cursor;
			const end = frameTime(start + itemDuration);
			cursor = end;
			return { ...item, start, end };
		});
	} else {
		const start = frameTime(clip.end);
		if (start + duration > episode.duration + 1 / NLE_FPS) {
			throw new Error("时间轴没有足够空间创建副本");
		}
		nextClips = [...track.clips, { ...copy, start, end: frameTime(start + duration) }].sort(
			(a, b) => a.start - b.start,
		);
	}
	const tracks = episode.tracks.map((candidate) =>
		candidate.id === track.id ? { ...candidate, clips: nextClips } : candidate,
	);
	return {
		episode: { ...episode, editVersion: 1, tracks, duration: timelineDuration(tracks) },
		newId,
	};
}

/** 把片段一分为二；右半段沿用原 id 之外的新 id，并推进 sourceIn。 */
export function splitNLEClip(
	episode: Episode,
	id: string,
	atTime: number,
	rightId: string,
): { episode: Episode; leftId: string; rightId: string } {
	const splitAt = frameTime(atTime);
	let found = false;
	const tracks = episode.tracks.map((track) => {
		const index = track.clips.findIndex((clip) => clip.id === id);
		if (index < 0) return track;
		found = true;
		const clip = track.clips[index];
		if (splitAt <= clip.start + 1 / NLE_FPS - 1e-6 || splitAt >= clip.end - 1 / NLE_FPS + 1e-6)
			throw new Error("分割点必须位于片段内部");
		const left: TimelineClip = { ...clip, end: splitAt };
		const baseEdit = { ...defaultClipEdit, ...clip.edit };
		const right: TimelineClip = {
			...clip,
			id: rightId,
			start: splitAt,
			edit: {
				...baseEdit,
				sourceIn: baseEdit.sourceIn + (splitAt - clip.start) * baseEdit.speed,
			},
		};
		validateClipEdit(left);
		validateClipEdit(right);
		const clips = [...track.clips];
		clips.splice(index, 1, left, right);
		return { ...track, clips };
	});
	if (!found) throw new Error("片段不存在");
	return {
		episode: { ...episode, editVersion: 1, tracks, duration: timelineDuration(tracks) },
		leftId: id,
		rightId,
	};
}

/** 在阈值内吸附到最近的时间点（播放头、片段边界等）。 */
export function snapTimelineTime(time: number, points: readonly number[], threshold = 0.15) {
	const frame = frameTime(time);
	let best = frame;
	let bestDistance = threshold + 1;
	for (const point of points) {
		if (!Number.isFinite(point)) continue;
		const candidate = frameTime(point);
		const distance = Math.abs(candidate - frame);
		if (distance <= threshold && distance < bestDistance) {
			best = candidate;
			bestDistance = distance;
		}
	}
	return best;
}

/** 供时间轴吸附使用的边界集合：0、总时长、播放头与所有片段起止。 */
export function timelineSnapPoints(episode: Episode, extra: readonly number[] = []) {
	return [
		...new Set(
			[
				0,
				episode.duration,
				...extra,
				...episode.tracks.flatMap((track) => track.clips.flatMap((clip) => [clip.start, clip.end])),
			].map(frameTime),
		),
	];
}

/** 取指定时间所在轨道类型的片段；时间正好落在尾部时取前一段。 */
export function clipAtTime(episode: Episode, trackType: TimelineTrackType, time: number) {
	const at = frameTime(time);
	return episode.tracks
		.filter((track) => track.type === trackType)
		.flatMap((track) => track.clips)
		.find((clip) => at >= clip.start && at < clip.end);
}

export function formatFrameTime(seconds: number) {
	const frames = Math.max(0, Math.round(seconds * NLE_FPS));
	return [
		Math.floor(frames / (3600 * NLE_FPS)),
		Math.floor(frames / (60 * NLE_FPS)) % 60,
		Math.floor(frames / NLE_FPS) % 60,
		frames % NLE_FPS,
	]
		.map((value) => String(value).padStart(2, "0"))
		.join(":");
}
