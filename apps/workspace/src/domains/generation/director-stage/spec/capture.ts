/**
 * 机位与多方位截图 —— 纯数学层，不依赖 three。
 *
 * 为什么要单独一层：环绕拍摄、方位角、文件命名都是可测的算术，
 * 把它们留在视口组件里就只能靠肉眼看渲染结果对不对。
 *
 * 约定：方位角以 +Z 为 0°、绕 Y 轴顺时针增大（与 three 的 `atan2(x, z)` 一致），
 * 环绕时保持原有距离与高度，只改水平角 —— 这样多方位截图是同一构图转一圈。
 */

import type { CapturePreset } from "./scene";
import type { Vec3 } from "./types";

/** 截图预设的文案与张数，顺序即界面顺序。 */
export const capturePresets: readonly {
	id: CapturePreset;
	label: string;
	count: number;
}[] = [
	{ id: "current", label: "当前视角", count: 1 },
	{ id: "four", label: "四方位", count: 4 },
	{ id: "twelve", label: "十二方位", count: 12 },
];

/** 预设 -> 张数；未知预设按单张处理。 */
export const captureCount = (preset: CapturePreset): number =>
	capturePresets.find((item) => item.id === preset)?.count ?? 1;

/**
 * 预设 -> 环绕方位角（度）。
 *
 * - `current`：只拍当前朝向（`baseAzimuth`）；
 * - `four`：0°/90°/180°/270°，以当前朝向为起点；
 * - `twelve`：每 30° 一张，同样以当前朝向为起点。
 *
 * 以当前朝向为起点而不是绝对 0°，是为了让"再拍一圈"从用户现在的视角开始，
 * 不用先把机位摆回某个固定角度。
 */
export const captureAzimuths = (preset: CapturePreset, baseAzimuth = 0): number[] => {
	const count = captureCount(preset);
	if (count <= 1) return [baseAzimuth];
	const step = 360 / count;
	return Array.from({ length: count }, (_, index) => baseAzimuth + index * step);
};

/** 由相机位置与注视点算出水平角（度）。 */
export const cameraAzimuth = (position: Vec3, target: Vec3): number => {
	const dx = position[0] - target[0];
	const dz = position[2] - target[2];
	return (Math.atan2(dx, dz) * 180) / Math.PI;
};

/**
 * 环绕位姿：距离与高度不变，只换水平角。
 *
 * 相机正好落在注视点正上方时水平距离为 0，方位角无意义，
 * 这里原样返回当前位姿，避免除零把相机甩到奇怪的位置。
 */
export const orbitCameraPose = (position: Vec3, target: Vec3, azimuthDegrees: number): Vec3 => {
	const dx = position[0] - target[0];
	const dz = position[2] - target[2];
	const radius = Math.hypot(dx, dz);
	if (radius < 1e-6) return [...position] as Vec3;
	const radians = (azimuthDegrees * Math.PI) / 180;
	return [
		target[0] + Math.sin(radians) * radius,
		position[1],
		target[2] + Math.cos(radians) * radius,
	];
};

/** 一个预设的全部镜头：位置与注视点。 */
export const capturePoses = (
	position: Vec3,
	target: Vec3,
	preset: CapturePreset,
): { position: Vec3; target: Vec3 }[] => {
	const base = cameraAzimuth(position, target);
	return captureAzimuths(preset, base).map((azimuth) => ({
		position:
			preset === "current" ? ([...position] as Vec3) : orbitCameraPose(position, target, azimuth),
		target: [...target] as Vec3,
	}));
};

/** 截图文件名：与上游一致，`<名字>-截图<两位序号>`。 */
export const captureShotName = (baseName: string, index: number): string =>
	`${baseName}-截图${String(index + 1).padStart(2, "0")}`;
