import type { Episode, TimelineClip, TimelineClipEdit, TimelineTrackType } from "./sample";

export const NLE_FPS = 30;
export const frameTime = (seconds: number) => Math.round(seconds * NLE_FPS) / NLE_FPS;
export const defaultClipEdit: TimelineClipEdit = {
	sourceIn: 0,
	speed: 1,
	volume: 1,
	x: 0,
	y: 0,
	scale: 1,
	rotation: 0,
	opacity: 1,
};

export function sourceTimeForClip(clip: TimelineClip, timelineTime: number) {
	const edit = { ...defaultClipEdit, ...clip.edit };
	return (
		edit.sourceIn +
		Math.max(0, Math.min(timelineTime - clip.start, clip.end - clip.start)) * edit.speed
	);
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
		edit.scale < 0.1 ||
		edit.scale > 3 ||
		Math.abs(edit.x) > 1 ||
		Math.abs(edit.y) > 1 ||
		Math.abs(edit.rotation) > 180 ||
		edit.opacity < 0 ||
		edit.opacity > 1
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
): Episode {
	validateClipEdit(clip);
	const existing = episode.tracks.find((track) => track.type === type);
	const tracks = existing
		? episode.tracks.map((track) =>
				track === existing ? { ...track, clips: [...track.clips, clip] } : track,
			)
		: [
				...episode.tracks,
				{
					id: `track-${type}`,
					type,
					label: type === "caption" ? "字幕" : type === "music" ? "音乐" : "旁白",
					clips: [clip],
				},
			];
	return { ...episode, editVersion: 1, tracks, duration: timelineDuration(tracks) };
}

export function removeNLEClip(episode: Episode, id: string): Episode {
	const tracks = episode.tracks.map((track) => ({
		...track,
		clips: track.clips.filter((clip) => clip.id !== id),
	}));
	return { ...episode, editVersion: 1, tracks, duration: timelineDuration(tracks) };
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
