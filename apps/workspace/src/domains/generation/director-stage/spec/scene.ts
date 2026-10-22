/**
 * 场景、画幅、几何体与画布导出的规格 —— 导演台数值契约的唯一来源。
 *
 * 全部数值取自上游产物 `director/assets/index-*.js`（`PC` 场景默认值、
 * `XR` 画幅预设、`UT` 几何体、`Ma` 导出参数及各滑杆的 min/max），
 * 见 docs/dev/director-stage/PLAN.md「S0 规格提取」。
 */

import type { Vec3 } from "./body-types";

/** 场景级默认值：新建导演台、或历史数据缺字段时的兜底。 */
export const sceneDefaults = {
	/** 场景整体缩放。 */
	scale: 1 as number,
	/** 场景整体位移（米）。 */
	position: [0, 0, 0] as unknown as Vec3,
	/** 场景整体旋转（度）。 */
	rotation: [0, 0, 0] as unknown as Vec3,
	/** 天空背景色，未导入全景图时生效。 */
	backgroundColor: "#000000",
	/** 全景球水平旋转（度）。 */
	panoramaYaw: 0,
	/** 全景球半径（米）。 */
	panoramaRadius: 60,
	showLabels: true,
	showGrid: true,
	/** 网格吸附独立于网格显示。 */
	snapToGrid: false,
	showGround: true,
	groundOpacity: 0.4,
	groundHeight: 0,
} as const;

/** 数值范围，前端滑杆与校验共用一份，避免两处各写一遍。 */
export interface Range {
	min: number;
	max: number;
	step: number;
}

export const sceneLimits = {
	groundHeight: { min: -5, max: 5, step: 0.1 } as Range,
	groundOpacity: { min: 0, max: 1, step: 0.01 } as Range,
	panoramaYaw: { min: -180, max: 180, step: 1 } as Range,
	panoramaRadius: { min: 10, max: 300, step: 1 } as Range,
	cameraFov: { min: 10, max: 120, step: 0.1 } as Range,
	characterScale: { min: 0.2, max: 3, step: 0.01 } as Range,
	crowdRows: { min: 1, max: 12, step: 1 } as Range,
	crowdColumns: { min: 1, max: 12, step: 1 } as Range,
	/** 群众间距（米）。 */
	crowdSpacing: { min: 0.1, max: 10, step: 0.1 } as Range,
} as const;

/** 基础几何体种类，顺序即「几何模型」子菜单顺序。 */
export type GeometryKind = "box" | "sphere" | "cylinder" | "torus" | "cone" | "pyramid";

export const geometryKinds: readonly { kind: GeometryKind; label: string }[] = [
	{ kind: "box", label: "立方体" },
	{ kind: "sphere", label: "球体" },
	{ kind: "cylinder", label: "圆柱体" },
	{ kind: "torus", label: "环状体" },
	{ kind: "cone", label: "圆锥" },
	{ kind: "pyramid", label: "棱锥" },
];

/** 视图画幅预设：`value` 为 null 表示「自动」（跟随视口）。 */
export interface AspectPreset {
	id: string;
	label: string;
	value: number | null;
}

export const aspectPresets: readonly AspectPreset[] = [
	{ id: "auto", label: "自动", value: null },
	{ id: "1:1", label: "1:1", value: 1 },
	{ id: "2:1", label: "2:1", value: 2 },
	{ id: "3:4", label: "3:4", value: 3 / 4 },
	{ id: "4:3", label: "4:3", value: 4 / 3 },
	{ id: "16:9", label: "16:9", value: 16 / 9 },
	{ id: "21:9", label: "21:9", value: 21 / 9 },
	{ id: "9:16", label: "9:16", value: 9 / 16 },
];

export const defaultAspectPresetId = "auto";

/** 画幅预设 -> 宽高比；「自动」与未知 id 返回 null。 */
export const aspectValueOf = (id: string | undefined): number | null =>
	aspectPresets.find((preset) => preset.id === id)?.value ?? null;

/**
 * 导演台导出的视频参数。与画布侧现有编码链路一致（MediaRecorder / H.264），
 * 因此不需要引入新的编码依赖。
 */
export const directorVideoExport = {
	width: 1280,
	height: 720,
	fps: 30,
	videoBitsPerSecond: 6_000_000,
	mimeTypes: ["video/mp4;codecs=avc1.42E01E", "video/mp4;codecs=avc1", "video/mp4"],
} as const;

/** 时间轴：关键帧吸附帧率与默认时长（秒）。 */
export const directorTimeline = {
	fps: 30,
	defaultDurationSeconds: 10,
} as const;

/** 截图预设：单视角 / 四方位 / 十二方位。 */
export type CapturePreset = "current" | "four" | "twelve";

export const capturePresets: readonly { id: CapturePreset; label: string; count: number }[] = [
	{ id: "current", label: "当前视角截图", count: 1 },
	{ id: "four", label: "四方位截图", count: 4 },
	{ id: "twelve", label: "十二方位截图", count: 12 },
];

/** 方位截图时每张之间的水平夹角（度）。 */
export const captureStepDegrees = (preset: CapturePreset): number =>
	preset === "four" ? 90 : preset === "twelve" ? 30 : 0;

/** 模型导入允许的扩展名；其余后缀一律提示不支持。 */
export const localModelExtensions = [".fbx", ".obj"] as const;

/** 网格吸附步长（米）；关闭吸附时不生效，且不影响网格显示。 */
export const gridSnapStep = 1;

/** 新建机位的默认取景（位置在人体视线高度后方 5.4 米处）。 */
export const defaultCamera = {
	fov: 50,
	position: [0, 1.55, 5.4] as unknown as Vec3,
	target: [0, 1.05, 0] as unknown as Vec3,
} as const;

/**
 * 新建导演台的默认项目：1 个角色 + 1 个机位 + 1 个与机位绑定的机位物体。
 * 字段名与落库结构一致，供建库时直接展开。
 */
export const defaultProject = {
	version: 1,
	/** 默认角色：男性素体、站立、取色板首色。 */
	character: {
		id: "char_default_a",
		name: "角色1",
		kind: "character",
		bodyType: "mannequin",
		color: "#4F8EF7",
		posePresetId: "stand",
		rigType: "ue4-mannequin",
	} as const,
	/** 默认机位。 */
	camera: { id: "cam_1", name: "机位1", fov: 50, targetMode: "manual" } as const,
	/** 与机位绑定的场景物体，名字跟随机位。 */
	cameraObject: { id: "cam_object_1", kind: "camera", linkedCameraId: "cam_1" } as const,
} as const;

/** 导演台界面的默认状态（视图模式、变换模式、面板开关等）。 */
export const directorUiDefaults = {
	viewMode: "director" as "director" | "camera",
	transformMode: "translate" as "translate" | "rotate" | "scale",
	viewportAspectRatio: "auto",
	viewportRuleOfThirdsEnabled: false,
	viewportPanelsCollapsed: false,
	inspectorMode: "auto" as "auto" | "properties" | "pose",
} as const;

/** 全景图允许的扩展名；只接受严格 2:1 的等距柱状图。 */
export const panoramaExtensions = [".jpg", ".jpeg", ".png", ".webp"] as const;
export const panoramaAspectRatio = 2;
