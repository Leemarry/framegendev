import { describe, expect, it } from "vitest";

import { createDefaultProject, type DirectorProject, type DirectorTrack } from "../model/document";
import { addCharacter, setObjectTransform } from "./project-operations";
import {
	clampTimelineTime,
	autoKeyframe,
	fullTimelineView,
	keyframeAt,
	keyframeValueFor,
	minTimelineSpan,
	panTimelineView,
	timeInView,
	timeToPercent,
	zoomTimelineView,
	moveKeyframe,
	removeKeyframe,
	sampleProject,
	sampleTrack,
	setTimelineDuration,
	timelineTrackOf,
	tracksOfTarget,
	upsertKeyframe,
	type TrackRef,
} from "./timeline-operations";

const ref: TrackRef = { targetType: "object", targetId: "char_default_a", property: "position" };

const base = (): DirectorProject => createDefaultProject();

const trackOf = (project: DirectorProject) => timelineTrackOf(project, ref);

describe("时间吸附", () => {
	it("按 30fps 吸附并夹进时长", () => {
		expect(clampTimelineTime(0.05, 10)).toBeCloseTo(0.0667, 4);
		expect(clampTimelineTime(-1, 10)).toBe(0);
		expect(clampTimelineTime(99, 10)).toBe(10);
	});
});

describe("关键帧写入", () => {
	it("首次写入建轨道", () => {
		const project = upsertKeyframe(base(), ref, 0, [0, 0, 0]);
		expect(trackOf(project)?.keyframes).toHaveLength(1);
	});

	it("同一帧覆盖而不是追加", () => {
		const once = upsertKeyframe(base(), ref, 0, [0, 0, 0]);
		const twice = upsertKeyframe(once, ref, 0, [1, 1, 1]);
		expect(trackOf(twice)?.keyframes).toHaveLength(1);
		expect(trackOf(twice)?.keyframes[0]?.value).toEqual([1, 1, 1]);
	});

	it("不同帧插入并保持时间升序", () => {
		const project = [2, 0, 1].reduce(
			(current, time) => upsertKeyframe(current, ref, time, [time, 0, 0]),
			base(),
		);
		expect(trackOf(project)?.keyframes.map((keyframe) => keyframe.time)).toEqual([0, 1, 2]);
	});

	it("时间写进数据前已吸附", () => {
		const project = upsertKeyframe(base(), ref, 0.71, [0, 0, 0]);
		expect(trackOf(project)?.keyframes[0]?.time).toBeCloseTo(0.7, 6);
	});

	it("机位位置和 FOV 都能从项目里读取关键帧值", () => {
		const project = base();
		const camera = project.cameras[0]!;
		expect(keyframeValueFor(project, camera.id, "position")).toEqual(camera.transform.position);
		expect(keyframeValueFor(project, camera.id, "fov")).toBe(camera.fov);
	});
});

describe("关键帧删除与移动", () => {
	it("删到空时轨道一起移除", () => {
		const project = upsertKeyframe(base(), ref, 0, [0, 0, 0]);
		const removed = removeKeyframe(project, ref, 0);
		expect(timelineTrackOf(removed, ref)).toBeUndefined();
	});

	it("删不存在的帧原样返回", () => {
		const project = upsertKeyframe(base(), ref, 0, [0, 0, 0]);
		expect(removeKeyframe(project, ref, 5)).toBe(project);
	});

	it("移动关键帧保留取值并覆盖目标帧", () => {
		let project = upsertKeyframe(base(), ref, 0, [1, 0, 0]);
		project = upsertKeyframe(project, ref, 1, [2, 0, 0]);
		const moved = moveKeyframe(project, ref, 0, 1);
		const keyframes = trackOf(moved)?.keyframes ?? [];
		expect(keyframes).toHaveLength(1);
		expect(keyframes[0]?.time).toBe(1);
		expect(keyframes[0]?.value).toEqual([1, 0, 0]);
	});
});

describe("时长", () => {
	it("缩短时长时裁掉末尾关键帧与空轨道", () => {
		let project = upsertKeyframe(base(), ref, 1, [0, 0, 0]);
		project = upsertKeyframe(project, ref, 8, [1, 1, 1]);
		const shortened = setTimelineDuration(project, 2);
		expect(shortened.timeline.durationSeconds).toBe(2);
		expect(trackOf(shortened)?.keyframes).toHaveLength(1);
	});

	it("时长为 0 时按下限 1 秒处理", () => {
		expect(setTimelineDuration(base(), 0).timeline.durationSeconds).toBe(1);
	});
});

describe("采样", () => {
	const track = {
		targetType: "object" as const,
		targetId: "char_default_a",
		property: "position" as const,
		keyframes: [
			{ time: 0, value: [0, 0, 0] as [number, number, number] },
			{ time: 2, value: [4, 2, -2] as [number, number, number] },
		],
	};

	it("空轨道返回 null", () => {
		expect(sampleTrack({ ...track, keyframes: [] }, 1)).toBeNull();
	});

	it("首帧之前取首帧、末帧之后取末帧", () => {
		expect(sampleTrack(track, -1)).toEqual([0, 0, 0]);
		expect(sampleTrack(track, 99)).toEqual([4, 2, -2]);
	});

	it("中间线性插值", () => {
		expect(sampleTrack(track, 1)).toEqual([2, 1, -1]);
	});

	it("标量属性按数值插值", () => {
		const fovTrack = {
			targetType: "camera" as const,
			targetId: "cam_1",
			property: "fov" as const,
			keyframes: [
				{ time: 0, value: 40 },
				{ time: 2, value: 60 },
			],
		};
		expect(sampleTrack(fovTrack, 1)).toBe(50);
	});

	it("姿势按通道并集插值，缺失通道按 0 处理", () => {
		const poseTrack: DirectorTrack = {
			targetType: "object" as const,
			targetId: "char_default_a",
			property: "pose" as const,
			keyframes: [
				{ time: 0, value: { "leftShoulder.lift": 0 } as Record<string, number> },
				{
					time: 2,
					value: { "leftShoulder.lift": 60, "leftElbow.bend": 30 } as Record<string, number>,
				},
			],
		};
		expect(sampleTrack(poseTrack, 1)).toEqual({
			"leftShoulder.lift": 30,
			"leftElbow.bend": 15,
		});
	});

	it("采样不改写项目数据", () => {
		const project = upsertKeyframe(base(), ref, 0, [0, 0, 0]);
		const before = JSON.stringify(project);
		sampleProject(project, 0.5);
		expect(JSON.stringify(project)).toBe(before);
	});

	it("整份项目采样按目标汇总", () => {
		const project = upsertKeyframe(base(), ref, 0, [0, 0, 0]);
		const samples = sampleProject(project, 0);
		expect(samples).toHaveLength(1);
		expect(samples[0]?.targetId).toBe("char_default_a");
		expect(samples[0]?.property).toBe("position");
	});
});

describe("轨道查询", () => {
	it("按目标取全部轨道", () => {
		let project = upsertKeyframe(base(), ref, 0, [0, 0, 0]);
		project = upsertKeyframe(
			project,
			{ targetType: "object", targetId: "char_default_a", property: "rotation" },
			0,
			[0, 0, 0],
		);
		expect(tracksOfTarget(project, "char_default_a")).toHaveLength(2);
	});

	it("关键帧是否落在当前帧", () => {
		const project = upsertKeyframe(base(), ref, 1, [0, 0, 0]);
		const track = trackOf(project);
		expect(track && keyframeAt(track, 1, 10)).toBeTruthy();
		expect(track && keyframeAt(track, 2, 10)).toBeUndefined();
	});
});

describe("时间轴视野", () => {
	const duration = 10;

	it("默认窗口覆盖整条时间轴", () => {
		expect(fullTimelineView(duration)).toEqual({ start: 0, span: duration });
	});

	it("缩放以锚点为不动点", () => {
		const view = { start: 0, span: duration };
		const zoomed = zoomTimelineView(view, 2, 5, duration);
		expect(zoomed.span).toBe(5);
		// 锚点 5 秒在缩放前后都落在窗口正中。
		expect(timeToPercent(5, zoomed)).toBeCloseTo(50, 6);
	});

	it("缩到最窄不再继续", () => {
		let view = { start: 0, span: duration };
		for (let index = 0; index < 20; index += 1) view = zoomTimelineView(view, 2, 0, duration);
		expect(view.span).toBe(minTimelineSpan);
	});

	it("平移不越界", () => {
		const view = { start: 0, span: 4 };
		expect(panTimelineView(view, -3, duration).start).toBe(0);
		expect(panTimelineView(view, 99, duration).start).toBe(duration - 4);
	});

	it("非法缩放因子原样返回", () => {
		const view = { start: 0, span: 4 };
		expect(zoomTimelineView(view, 0, 1, duration)).toBe(view);
	});

	it("百分比与可见性判定一致", () => {
		const view = { start: 2, span: 4 };
		expect(timeToPercent(4, view)).toBeCloseTo(50, 6);
		expect(timeInView(2, view)).toBe(true);
		expect(timeInView(6, view)).toBe(true);
		expect(timeInView(6.5, view)).toBe(false);
	});
});

describe("自动帧", () => {
	it("改过的属性补一个关键帧，没改的不补", () => {
		const base = addCharacter(createDefaultProject());
		const character = base.objects[0];
		if (!character) throw new Error("没有创建出角色");
		const moved = setObjectTransform(base, character.id, { position: [1, 0, 0] });
		const keyed = autoKeyframe(base, moved, character.id, 2);
		const position = timelineTrackOf(keyed, {
			targetType: "object",
			targetId: character.id,
			property: "position",
		});
		expect(position?.keyframes.map((keyframe) => keyframe.time)).toEqual([2]);
		// 位置变了、旋转没变，旋转轨道不该凭空长出来。
		expect(
			timelineTrackOf(keyed, {
				targetType: "object",
				targetId: character.id,
				property: "rotation",
			}),
		).toBeUndefined();
	});
	it("值没变就不写帧", () => {
		const base = addCharacter(createDefaultProject());
		const character = base.objects[0];
		if (!character) throw new Error("没有创建出角色");
		const keyed = autoKeyframe(base, { ...base }, character.id, 1);
		expect(keyed.timeline.tracks).toHaveLength(base.timeline.tracks.length);
	});
});
