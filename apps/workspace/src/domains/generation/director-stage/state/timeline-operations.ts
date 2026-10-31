/**
 * 时间轴操作 —— 关键帧的增删改与采样。
 *
 * 两条硬规则：
 * 1. **时间一律吸附到 30fps**：不吸附的话，两次拖动会留下 0.0333 秒级的错位，
 *    回放看着像卡顿，且导出的帧与关键帧对不上。
 * 2. **采样是纯函数**：回放只是"按时间算出当前值"，绝不把插值结果写回项目数据 ——
 *    一旦写回，用户拖一次进度条就把原始关键帧毁了。
 */

import {
	snapTimeToFrame,
	type DirectorKeyframe,
	type DirectorKeyframeValue,
	type DirectorProject,
	type DirectorTrack,
	type DirectorTrackProperty,
	type DirectorTrackTarget,
} from "../model/document";
import { directorTimeline } from "../spec/scene";
import type { Vec3 } from "../spec/types";

/** 轨道定位：目标类型 + 目标 id + 属性。 */
export interface TrackRef {
	targetType: DirectorTrackTarget;
	targetId: string;
	property: DirectorTrackProperty;
}

const sameTrack = (track: DirectorTrack, ref: TrackRef): boolean =>
	track.targetType === ref.targetType &&
	track.targetId === ref.targetId &&
	track.property === ref.property;

/** 找一条轨道。 */
export const timelineTrackOf = (
	project: DirectorProject,
	ref: TrackRef,
): DirectorTrack | undefined => project.timeline.tracks.find((track) => sameTrack(track, ref));

/** 某个目标身上的全部轨道（对象/群众/机位共用）。 */
export const tracksOfTarget = (project: DirectorProject, targetId: string): DirectorTrack[] =>
	project.timeline.tracks.filter((track) => track.targetId === targetId);

/** 时间吸附并夹进时长范围。 */
export const clampTimelineTime = (
	time: number,
	durationSeconds: number = directorTimeline.defaultDurationSeconds,
): number => Math.min(Math.max(snapTimeToFrame(time), 0), durationSeconds);

const sortKeyframes = (keyframes: readonly DirectorKeyframe[]): DirectorKeyframe[] =>
	[...keyframes].sort((left, right) => left.time - right.time);

/**
 * 写入关键帧：同一帧上覆盖，不同帧上插入。
 *
 * 覆盖而不是追加，是因为用户拖滑杆时每一帧都在"写当前值"，
 * 追加会让同一时间点堆出几十个关键帧，采样结果取决于顺序，纯属自找麻烦。
 */
export const upsertKeyframe = (
	project: DirectorProject,
	ref: TrackRef,
	time: number,
	value: DirectorKeyframeValue,
): DirectorProject => {
	const at = clampTimelineTime(time, project.timeline.durationSeconds);
	const existing = timelineTrackOf(project, ref);
	const keyframes = sortKeyframes([
		...(existing?.keyframes.filter((keyframe) => keyframe.time !== at) ?? []),
		{ time: at, value },
	]);
	const nextTrack: DirectorTrack = { ...existing, ...ref, keyframes };
	return {
		...project,
		timeline: {
			...project.timeline,
			tracks: existing
				? project.timeline.tracks.map((track) => (sameTrack(track, ref) ? nextTrack : track))
				: [...project.timeline.tracks, nextTrack],
		},
	};
};

/** 删除某一帧；删空后轨道本身也移除，免得时间轴上留一条空行。 */
export const removeKeyframe = (
	project: DirectorProject,
	ref: TrackRef,
	time: number,
): DirectorProject => {
	const existing = timelineTrackOf(project, ref);
	if (!existing) return project;
	const at = clampTimelineTime(time, project.timeline.durationSeconds);
	const keyframes = existing.keyframes.filter((keyframe) => keyframe.time !== at);
	if (keyframes.length === existing.keyframes.length) return project;
	return {
		...project,
		timeline: {
			...project.timeline,
			tracks:
				keyframes.length === 0
					? project.timeline.tracks.filter((track) => !sameTrack(track, ref))
					: project.timeline.tracks.map((track) =>
							sameTrack(track, ref) ? { ...track, keyframes } : track,
						),
		},
	};
};

/** 把关键帧从一帧挪到另一帧；目标帧已有内容时覆盖。 */
export const moveKeyframe = (
	project: DirectorProject,
	ref: TrackRef,
	from: number,
	to: number,
): DirectorProject => {
	const existing = timelineTrackOf(project, ref);
	if (!existing) return project;
	const source = clampTimelineTime(from, project.timeline.durationSeconds);
	const target = clampTimelineTime(to, project.timeline.durationSeconds);
	const moved = existing.keyframes.find((keyframe) => keyframe.time === source);
	if (!moved || source === target) return project;
	const keyframes = sortKeyframes([
		...existing.keyframes.filter(
			(keyframe) => keyframe.time !== source && keyframe.time !== target,
		),
		{ time: target, value: moved.value },
	]);
	return {
		...project,
		timeline: {
			...project.timeline,
			tracks: project.timeline.tracks.map((track) =>
				sameTrack(track, ref) ? { ...track, keyframes } : track,
			),
		},
	};
};

/** 改总时长；比时长还靠后的关键帧一并裁掉，避免出现"看不见但还在算"的帧。 */
export const setTimelineDuration = (
	project: DirectorProject,
	durationSeconds: number,
): DirectorProject => {
	const duration = Math.max(1, snapTimeToFrame(durationSeconds));
	if (duration === project.timeline.durationSeconds) return project;
	return {
		...project,
		timeline: {
			...project.timeline,
			durationSeconds: duration,
			tracks: project.timeline.tracks
				.map((track) => ({
					...track,
					keyframes: track.keyframes.filter((keyframe) => keyframe.time <= duration),
				}))
				.filter((track) => track.keyframes.length > 0),
		},
	};
};

const lerp = (from: number, to: number, ratio: number): number => from + (to - from) * ratio;

const isVec3 = (value: DirectorKeyframeValue): value is Vec3 =>
	Array.isArray(value) && value.length === 3;

const isPose = (value: DirectorKeyframeValue): value is Record<string, number> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const lerpValue = (
	from: DirectorKeyframeValue,
	to: DirectorKeyframeValue,
	ratio: number,
): DirectorKeyframeValue => {
	if (typeof from === "number" && typeof to === "number") return lerp(from, to, ratio);
	if (isVec3(from) && isVec3(to)) {
		return [lerp(from[0], to[0], ratio), lerp(from[1], to[1], ratio), lerp(from[2], to[2], ratio)];
	}
	if (isPose(from) && isPose(to)) {
		const keys = new Set([...Object.keys(from), ...Object.keys(to)]);
		const merged: Record<string, number> = {};
		for (const key of keys) merged[key] = lerp(from[key] ?? 0, to[key] ?? 0, ratio);
		return merged;
	}
	// 类型不一致就当跳变：与其乱插值，不如让用户看到明显的不连续。
	return ratio < 1 ? from : to;
};

/**
 * 采样：给定轨道与时间，算出当前值。
 *
 * 首帧之前取首帧、末帧之后取末帧（保持状态），中间线性插值。
 * 轨道为空返回 `null`，调用方据此判断"这条属性没被动画"。
 */
export const sampleTrack = (track: DirectorTrack, time: number): DirectorKeyframeValue | null => {
	const keyframes = track.keyframes;
	if (keyframes.length === 0) return null;
	const first = keyframes[0];
	const last = keyframes[keyframes.length - 1];
	if (!first || !last) return null;
	if (time <= first.time) return first.value;
	if (time >= last.time) return last.value;
	for (let index = 0; index < keyframes.length - 1; index += 1) {
		const current = keyframes[index];
		const next = keyframes[index + 1];
		if (!current || !next) continue;
		if (time < current.time || time > next.time) continue;
		const span = next.time - current.time;
		const ratio = span <= 0 ? 0 : (time - current.time) / span;
		return lerpValue(current.value, next.value, ratio);
	}
	return last.value;
};

/** 某个时间点上是否有关键帧（按帧对齐后比较）。 */
export const keyframeAt = (
	track: DirectorTrack,
	time: number,
	durationSeconds: number = directorTimeline.defaultDurationSeconds,
): DirectorKeyframe | undefined => {
	const at = clampTimelineTime(time, durationSeconds);
	return track.keyframes.find((keyframe) => keyframe.time === at);
};

/**
 * 整份项目在某一时刻的采样结果，按目标分组。
 *
 * 回放时视口拿这个结果去覆盖显示，不写回 `project`。
 */
export const sampleProject = (
	project: DirectorProject,
	time: number,
): { targetId: string; property: DirectorTrackProperty; value: DirectorKeyframeValue }[] => {
	const samples: {
		targetId: string;
		property: DirectorTrackProperty;
		value: DirectorKeyframeValue;
	}[] = [];
	for (const track of project.timeline.tracks) {
		const value = sampleTrack(track, time);
		if (value === null) continue;
		samples.push({ targetId: track.targetId, property: track.property, value });
	}
	return samples;
};

/**
 * 取某个目标某个属性"此刻的值"，用于打关键帧。
 *
 * 从项目数据里现取，而不是从视口读 —— 用户在面板上改完滑杆立刻按「记录」，
 * 拿到的必须是数据里的新值，不能是上一帧渲染的旧值。
 */
/**
 * 自动帧：`next` 里被改动的属性，就地在这一帧补一个关键帧。
 *
 * 只比较「已经能记关键帧的属性」（`animatedProperties`），并且只在值确实变了时才写，
 * 否则每次撤销/重做、每次无关的提交都会往轨道里塞重复帧。
 */
export const autoKeyframe = (
	previous: DirectorProject,
	next: DirectorProject,
	targetId: string,
	time: number,
): DirectorProject => {
	let result = next;
	for (const property of animatedProperties(previous, targetId)) {
		if (!animatedProperties(next, targetId).includes(property)) continue;
		const before = keyframeValueFor(previous, targetId, property);
		const after = keyframeValueFor(next, targetId, property);
		if (after === null || before === null) continue;
		if (JSON.stringify(before) === JSON.stringify(after)) continue;
		// 与时间轴面板一致：对象轨道记在 `object` 上。
		result = upsertKeyframe(result, { targetType: "object", targetId, property }, time, after);
	}
	return result;
};

export const keyframeValueFor = (
	project: DirectorProject,
	targetId: string,
	property: DirectorTrackProperty,
): DirectorKeyframeValue | null => {
	const camera = project.cameras.find((item) => item.id === targetId);
	if (camera) {
		if (property === "fov") return camera.fov;
		if (property === "position") return [...camera.transform.position] as Vec3;
		if (property === "rotation") return [...camera.transform.rotation] as Vec3;
		if (property === "scale") return [...camera.transform.scale] as Vec3;
		return null;
	}
	const object = project.objects.find((item) => item.id === targetId);
	if (!object) return null;
	if (property === "position") return [...object.transform.position] as Vec3;
	if (property === "rotation") return [...object.transform.rotation] as Vec3;
	if (property === "scale") return [...object.transform.scale] as Vec3;
	if (object.kind !== "character") return null;
	return { ...object.characterRig.controls };
};

/** 参与动画的属性清单；机位多一条 `fov`。 */
export const animatedProperties = (
	project: DirectorProject,
	targetId: string,
): DirectorTrackProperty[] => {
	const base: DirectorTrackProperty[] = ["position", "rotation", "scale"];
	if (project.objects.some((object) => object.id === targetId && object.kind === "character")) {
		base.push("pose");
	}
	if (project.cameras.some((camera) => camera.id === targetId)) base.push("fov");
	return base;
};

/* --------------------------- 时间轴视野（缩放/平移） --------------------------- */

/** 时间轴可见窗口：从 `start` 秒开始，跨度 `span` 秒。 */
export interface TimelineView {
	start: number;
	span: number;
}

/** 最窄窗口：再窄就看不清关键帧了。 */
export const minTimelineSpan = 0.5;

/** 整条时间轴的默认窗口。 */
export const fullTimelineView = (durationSeconds: number): TimelineView => ({
	start: 0,
	span: Math.max(durationSeconds, minTimelineSpan),
});

/** 把窗口夹回合法范围：不越界、不小于最窄跨度。 */
export const clampTimelineView = (view: TimelineView, durationSeconds: number): TimelineView => {
	const span = Math.min(
		Math.max(view.span, minTimelineSpan),
		Math.max(durationSeconds, minTimelineSpan),
	);
	const start = Math.min(Math.max(view.start, 0), Math.max(durationSeconds - span, 0));
	return { start, span };
};

/**
 * 缩放窗口。
 *
 * `anchor` 是锚点时间（一般是鼠标位置或播放头）：缩放时它保持不动，
 * 否则每滚一次画面就整体漂移，用户永远对不上他刚才看的那一帧。
 */
export const zoomTimelineView = (
	view: TimelineView,
	factor: number,
	anchor: number,
	durationSeconds: number,
): TimelineView => {
	if (!(factor > 0)) return view;
	const clamped = clampTimelineView(view, durationSeconds);
	const ratio = (anchor - clamped.start) / clamped.span;
	const span = clamped.span / factor;
	return clampTimelineView({ start: anchor - ratio * span, span }, durationSeconds);
};

/** 平移窗口（秒）。 */
export const panTimelineView = (
	view: TimelineView,
	deltaSeconds: number,
	durationSeconds: number,
): TimelineView =>
	clampTimelineView({ start: view.start + deltaSeconds, span: view.span }, durationSeconds);

/** 时间在窗口里的百分比位置，用于摆放关键帧标记。 */
export const timeToPercent = (time: number, view: TimelineView): number =>
	((time - view.start) / view.span) * 100;

/** 窗口是否把这一帧包含在可见范围内。 */
export const timeInView = (time: number, view: TimelineView): boolean =>
	time >= view.start && time <= view.start + view.span;
