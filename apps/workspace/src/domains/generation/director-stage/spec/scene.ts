/**
 * 场景、画幅、几何体与画布导出的规格 —— 导演台数值契约的唯一来源。
 *
 * 全部数值取自上游产物 `director/assets/index-*.js`（`PC` 场景默认值、
 * `XR` 画幅预设、`UT` 几何体、`Ma` 导出参数及各滑杆的 min/max），
 * 见 docs/dev/director-stage/PLAN.md「S0 规格提取」。
 */

import type { Range, Vec3 } from "./types";

/** 场景级设置。字段与落库结构一一对应，不允许改名或复用。 */
export interface SceneSettings {
	scale: number;
	/** 场景整体位移（米）。 */
	position: Vec3;
	/** 场景整体旋转（度）。 */
	rotation: Vec3;
	/** 天空背景色，未导入全景图时生效。 */
	backgroundColor: string;
	/** 全景球水平旋转（度）。 */
	panoramaYaw: number;
	/** 全景球半径（米）。 */
	panoramaRadius: number;
	showLabels: boolean;
	showGrid: boolean;
	/** 网格吸附独立于网格显示。 */
	snapToGrid: boolean;
	showGround: boolean;
	groundOpacity: number;
	groundHeight: number;
}

/** 场景默认值：新建导演台、或历史数据缺字段时的兜底。 */
export const sceneDefaults: SceneSettings = {
	scale: 1,
	position: [0, 0, 0],
	rotation: [0, 0, 0],
	backgroundColor: "#000000",
	panoramaYaw: 0,
	panoramaRadius: 60,
	showLabels: true,
	showGrid: true,
	snapToGrid: false,
	showGround: true,
	groundOpacity: 0.4,
	groundHeight: 0,
};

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

/** 道具的缩放范围：角色有专门的比例限制，道具放宽到 0.1–5 倍。 */
export const objectScaleRange: Range = { min: 0.1, max: 5, step: 0.01 };

/** 位置滑杆范围（米）：舞台半边长 20，留一点余量给舞台外的构图。 */
export const objectPositionRange: Range = { min: -20, max: 20, step: 0.1 };

/** 旋转滑杆范围（度）。 */
export const objectRotationRange: Range = { min: -180, max: 180, step: 1 };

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

/**
 * 时间轴面板的尺寸与拖拽限位（px）。
 *
 * 取上游 store 的两个常量：默认高度 `RC = 260`、最小 `IC = 140`，
 * 以及拖拽上限 `max(IC, 视口高 - UB)` 里的 `UB = 160`。
 * 之前这里写的是 208 / 120 / 420，是凭观感拍的数，与上游差 52px。
 */
export const timelineLimits = {
	default: 260,
	min: 140,
	/** 拖到最高时给视口留出的高度。 */
	viewportGap: 160,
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

/** 新建机位的默认取景：机位在视线高度后方 5.4 米，注视角色胸口。 */
export const defaultCamera: { fov: number; position: Vec3; target: Vec3 } = {
	fov: 50,
	position: [0, 1.55, 5.4],
	target: [0, 1.05, 0],
};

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
