/**
 * UE4 人偶的骨骼契约 —— 角色骨骼动画的唯一事实源。
 *
 * 上游的角色不是程序化人偶，而是 `public/director/models/ue-mannequin-retopology.glb`
 * 这份 UE4 人偶重拓扑模型（1 个 SkinnedMesh + Biped 骨骼）。姿势、体型差异**全部**
 * 通过改 Biped 骨骼实现：旋转改关节、缩放改骨骼粗细、`body.offsetY` 改骨盆位置。
 *
 * 数值与公式逐条取自上游产物 `director/assets/index-*.js`：
 *
 * | 上游符号 | 含义 | 本文件 |
 * | --- | --- | --- |
 * | `iU()` | 骨骼缩放的基线 | `baselineBoneScales` |
 * | `oU(bodyType)` | 各体型对基线的覆盖 | `bodyBoneScales` |
 * | `rU(bodyType)` | 整体缩放 | `bodyRigScale` |
 * | `sU()` | 默认手臂微曲 | `defaultArmPose` |
 * | `lU(controls, bodyType)` | 控制表 → 骨骼旋转 | `rigRotations` |
 * | `aU(controls)` | 控制表 → 骨骼位移 | `rigOffsets` |
 * | `Dy(bodyType)` | 关节角上限 | `jointAngleLimit`（在 `spec/body-types.ts`） |
 * | `DS(bodyType)` | 身高，用于标签与取景 | `rigHeight` |
 * | `eU = 1/.0254` | 米 → 英寸（模型单位） | `METERS_TO_INCHES` |
 *
 * 上游的骨骼名经 GLTFLoader 规范化后空格变下划线，因此这里也用下划线，与模型里的
 * `Bip001 Pelvis_03` 逐个对应。**不要在别处再抄一份骨骼名或倍率。**
 */

import type { BodyTypeId } from "./body-types";

/** 模型单位是英寸；`body.offsetY` 是米，写进骨骼前要换算。 */
export const METERS_TO_INCHES = 1 / 0.0254;

/** 参与姿势/缩放的骨骼。顺序无关，渲染层按名字取。 */
export const rigBones = {
	pelvis: "Bip001_Pelvis_03",
	spine: "Bip001_Spine_04",
	spine1: "Bip001_Spine1_05",
	neck: "Bip001_Neck_06",
	head: "Bip001_Head_055",
	leftClavicle: "Bip001_L_Clavicle_07",
	rightClavicle: "Bip001_R_Clavicle_031",
	leftUpperArm: "Bip001_L_UpperArm_08",
	rightUpperArm: "Bip001_R_UpperArm_032",
	leftForearm: "Bip001_L_Forearm_09",
	rightForearm: "Bip001_R_Forearm_033",
	leftHand: "Bip001_L_Hand_010",
	rightHand: "Bip001_R_Hand_034",
	leftThigh: "Bip001_L_Thigh_057",
	rightThigh: "Bip001_R_Thigh_061",
	leftCalf: "Bip001_L_Calf_058",
	rightCalf: "Bip001_R_Calf_062",
	leftFoot: "Bip001_L_Foot_059",
	rightFoot: "Bip001_R_Foot_063",
} as const;

/** 骨骼缩放：基线。上游 `iU()` 只有 `Spine1` 不是 1。 */
export const baselineBoneScales: Readonly<Record<string, readonly [number, number, number]>> = {
	[rigBones.head]: [1, 1, 1],
	[rigBones.neck]: [1, 1, 1],
	[rigBones.pelvis]: [1, 1, 1],
	[rigBones.spine]: [1, 1, 1],
	[rigBones.spine1]: [1, 1.02, 1.02],
	[rigBones.leftClavicle]: [1, 1, 1],
	[rigBones.rightClavicle]: [1, 1, 1],
	[rigBones.leftUpperArm]: [1, 1, 1],
	[rigBones.rightUpperArm]: [1, 1, 1],
	[rigBones.leftForearm]: [1, 1, 1],
	[rigBones.rightForearm]: [1, 1, 1],
	[rigBones.leftHand]: [1, 1, 1],
	[rigBones.rightHand]: [1, 1, 1],
	[rigBones.leftThigh]: [1, 1, 1],
	[rigBones.rightThigh]: [1, 1, 1],
	[rigBones.leftCalf]: [1, 1, 1],
	[rigBones.rightCalf]: [1, 1, 1],
	[rigBones.leftFoot]: [1, 1, 1],
	[rigBones.rightFoot]: [1, 1, 1],
};

type BoneScaleOverrides = Readonly<Record<string, readonly [number, number, number]>>;

/**
 * 各体型对骨骼缩放的覆盖（上游 `oU()`）。
 *
 * 注意 `mannequin`（男性素体）不是空表：上游 `default` 分支也给了骨盆与腰椎一点点加宽。
 * 二头身把头的骨骼放大到 4 倍——身形的「大头」完全是靠骨骼缩放得到的。
 */
const bodyScaleOverrides: Readonly<Record<BodyTypeId, BoneScaleOverrides>> = {
	mannequin: {
		[rigBones.pelvis]: [1, 1.02, 1.02],
		[rigBones.spine1]: [1, 1.02, 1.02],
	},
	female: {
		[rigBones.pelvis]: [1, 1.04, 1.04],
		[rigBones.spine]: [0.98, 0.9, 0.94],
		[rigBones.spine1]: [0.98, 1, 1],
		[rigBones.leftClavicle]: [0.92, 1, 1],
		[rigBones.rightClavicle]: [0.92, 1, 1],
		[rigBones.leftUpperArm]: [0.9, 0.9, 0.9],
		[rigBones.rightUpperArm]: [0.9, 0.9, 0.9],
		[rigBones.leftForearm]: [1, 0.88, 0.9],
		[rigBones.rightForearm]: [1, 0.88, 0.9],
		[rigBones.leftThigh]: [1, 0.96, 0.96],
		[rigBones.rightThigh]: [1, 0.96, 0.96],
	},
	broad: {
		[rigBones.pelvis]: [1.02, 1.12, 1.08],
		[rigBones.spine1]: [1.02, 1.22, 1.1],
		[rigBones.leftClavicle]: [1.12, 1, 1],
		[rigBones.rightClavicle]: [1.12, 1, 1],
		[rigBones.leftUpperArm]: [1, 1.12, 1.12],
		[rigBones.rightUpperArm]: [1, 1.12, 1.12],
		[rigBones.leftForearm]: [1, 1.08, 1.08],
		[rigBones.rightForearm]: [1, 1.08, 1.08],
		[rigBones.leftThigh]: [1.02, 1.1, 1.08],
		[rigBones.rightThigh]: [1.02, 1.1, 1.08],
	},
	muscular: {
		[rigBones.pelvis]: [1, 1.04, 1.04],
		[rigBones.spine]: [1.02, 1.1, 1.06],
		[rigBones.spine1]: [1.02, 1.26, 1.1],
		[rigBones.leftClavicle]: [1.16, 1, 1],
		[rigBones.rightClavicle]: [1.16, 1, 1],
		[rigBones.leftUpperArm]: [1, 1.18, 1.18],
		[rigBones.rightUpperArm]: [1, 1.18, 1.18],
		[rigBones.leftForearm]: [1, 1.12, 1.12],
		[rigBones.rightForearm]: [1, 1.12, 1.12],
		[rigBones.leftThigh]: [1, 1.12, 1.12],
		[rigBones.rightThigh]: [1, 1.12, 1.12],
	},
	slim: {
		[rigBones.pelvis]: [0.98, 0.75, 0.9],
		[rigBones.spine]: [0.98, 1, 1],
		[rigBones.spine1]: [0.98, 1, 1],
		[rigBones.leftClavicle]: [0.9, 1, 0.9],
		[rigBones.rightClavicle]: [0.9, 1, 0.9],
		[rigBones.leftUpperArm]: [0.96, 0.96, 0.96],
		[rigBones.rightUpperArm]: [0.96, 0.96, 0.96],
		[rigBones.leftForearm]: [1, 1, 0.78],
		[rigBones.rightForearm]: [1, 1, 0.78],
		[rigBones.leftThigh]: [1, 0.84, 0.84],
		[rigBones.rightThigh]: [1, 0.84, 0.84],
		[rigBones.leftCalf]: [1, 1, 1],
		[rigBones.rightCalf]: [1, 1, 1],
	},
	teen: {
		[rigBones.head]: [1.12, 1.12, 1.12],
		[rigBones.pelvis]: [0.96, 0.94, 0.94],
		[rigBones.spine1]: [0.96, 0.94, 0.94],
		[rigBones.leftUpperArm]: [0.96, 0.9, 0.9],
		[rigBones.rightUpperArm]: [0.96, 0.9, 0.9],
		[rigBones.leftThigh]: [0.96, 0.9, 0.9],
		[rigBones.rightThigh]: [0.96, 0.9, 0.9],
	},
	child: {
		[rigBones.head]: [1.34, 1.34, 1.34],
		[rigBones.pelvis]: [0.88, 0.9, 0.9],
		[rigBones.spine]: [1.2, 1.2, 1.2],
		[rigBones.spine1]: [0.84, 0.86, 0.86],
		[rigBones.leftUpperArm]: [0.84, 1.1, 1.1],
		[rigBones.rightUpperArm]: [0.84, 1.1, 1.1],
		[rigBones.leftForearm]: [1, 0.8, 0.8],
		[rigBones.rightForearm]: [1, 0.8, 0.8],
		[rigBones.leftThigh]: [0.7, 0.9, 0.9],
		[rigBones.rightThigh]: [0.7, 0.9, 0.9],
		[rigBones.leftCalf]: [0.82, 0.9, 0.9],
		[rigBones.rightCalf]: [0.82, 0.9, 0.9],
	},
	chibi: {
		[rigBones.head]: [4, 4, 4],
		[rigBones.neck]: [0.72, 0.76, 0.76],
		[rigBones.pelvis]: [0.92, 1.22, 1.22],
		[rigBones.spine]: [0.68, 1, 1],
		[rigBones.spine1]: [1, 0.9, 0.9],
		[rigBones.leftClavicle]: [1.24, 0.9, 0.9],
		[rigBones.rightClavicle]: [1.24, 0.9, 0.9],
		[rigBones.leftUpperArm]: [1.2, 1.3, 1.3],
		[rigBones.rightUpperArm]: [1.2, 1.3, 1.3],
		[rigBones.leftForearm]: [0.7, 1, 1],
		[rigBones.rightForearm]: [0.7, 1, 1],
		[rigBones.leftHand]: [1.45, 1, 1],
		[rigBones.rightHand]: [1.45, 1, 1],
		[rigBones.leftThigh]: [0.62, 0.8, 0.8],
		[rigBones.rightThigh]: [0.62, 0.8, 0.8],
		[rigBones.leftCalf]: [0.7, 0.9, 0.9],
		[rigBones.rightCalf]: [0.7, 0.9, 0.9],
		[rigBones.leftFoot]: [1.06, 0.82, 1.16],
		[rigBones.rightFoot]: [1.06, 0.82, 1.16],
	},
};

/** 某体型的完整骨骼缩放表：基线 + 覆盖。 */
export const bodyBoneScales = (
	bodyType: BodyTypeId,
): Readonly<Record<string, readonly [number, number, number]>> => ({
	...baselineBoneScales,
	...bodyScaleOverrides[bodyType],
});

/** 整体缩放（上游 `rU()`）：小孩、二头身连人带网格一起缩小。 */
export const bodyRigScale = (bodyType: BodyTypeId): readonly [number, number, number] => {
	if (bodyType === "teen") return [0.88, 0.88, 0.88];
	if (bodyType === "child") return [0.72, 0.72, 0.72];
	if (bodyType === "chibi") return [0.56, 0.56, 0.56];
	return [1, 1, 1];
};

/**
 * 身高（米，上游 `DS()`）。
 *
 * 用于显示标签高度与取景距离。`bodyTypes[].labelAnchorY` 是**胶囊人偶**的高度，
 * 两者不能混用：换渲染路径时标签必须跟着换表。
 */
export const rigHeight = (bodyType: BodyTypeId): number => {
	switch (bodyType) {
		case "female":
		case "slim":
			return 1.98;
		case "broad":
		case "muscular":
			return 2.08;
		case "teen":
			return 1.78;
		case "child":
			return 1.46;
		case "chibi":
			return 1.18;
		default:
			return 2.04;
	}
};

/** 标签相对头顶的留白（上游 `OR`）。 */
export const labelAnchorGap = 0.18;

/**
 * 默认手臂姿势（上游 `sU()`，弧度）。
 *
 * UE4 人偶的静止姿势是双臂微曲外张，不是笔直下垂；不套这一层会显得僵硬。
 * 这是**基线**，用户姿势叠加在它上面。
 */
export const defaultArmPose: Readonly<Record<string, readonly [number, number, number]>> = {
	[rigBones.leftUpperArm]: [0, 25 * (Math.PI / 180), 0],
	[rigBones.rightUpperArm]: [0, -25 * (Math.PI / 180), 0],
	[rigBones.leftForearm]: [0, 0, 25 * (Math.PI / 180)],
	[rigBones.rightForearm]: [0, 0, 25 * (Math.PI / 180)],
};

/** 位移通道键。上游只支持整体升降，靠移动骨盆实现。 */
export const rigOffsetChannel = "body.offsetY";

type Controls = Readonly<Record<string, number>>;

/** 读一个角度通道并夹到 ±limit（度）。 */
const readAngle = (controls: Controls, channel: string, limit: number): number => {
	const value = controls[channel] ?? 0;
	if (!Number.isFinite(value)) return 0;
	return Math.min(limit, Math.max(-limit, value));
};

const radians = (degrees: number): number => degrees * (Math.PI / 180);

/** 取反，但把 −0 归成 0：避免 `-0` 在快照与等值比较里制造噪声（与 `rig/skeleton.ts` 同一约定）。 */
const neg = (value: number): number => (value === 0 ? 0 : -value);

/**
 * 控制表 → 骨骼旋转（弧度）。上游 `lU()`。
 *
 * 每个通道落到哪根骨骼、绕哪个轴、是否取反，都在这里一次写清；渲染层只负责
 * 把结果写进 `bone.quaternion`。返回的键是骨骼名，值是按 X/Y/Z 顺序的欧拉角。
 */
export const rigRotations = (
	controls: Controls,
	limit: number,
): Record<string, readonly [number, number, number]> => {
	/** 躯干类：`[yaw, roll, -pitch]`（上游 `Rb`）。 */
	const body = (prefix: string): readonly [number, number, number] => [
		radians(readAngle(controls, `${prefix}.yaw`, limit)),
		radians(readAngle(controls, `${prefix}.roll`, limit)),
		neg(radians(readAngle(controls, `${prefix}.pitch`, limit))),
	];
	/** 头部：正号 pitch（上游 `nU`）。 */
	const head = (): readonly [number, number, number] => [
		radians(readAngle(controls, "head.yaw", limit)),
		radians(readAngle(controls, "head.roll", limit)),
		radians(readAngle(controls, "head.pitch", limit)),
	];
	/** 肩：`[twist, spread, -pitch]`（上游 `Ib`）。 */
	const shoulder = (side: "left" | "right"): readonly [number, number, number] => {
		const prefix = `${side}Shoulder`;
		return [
			radians(readAngle(controls, `${prefix}.twist`, limit)),
			radians(readAngle(controls, `${prefix}.spread`, limit)),
			neg(radians(readAngle(controls, `${prefix}.pitch`, limit))),
		];
	};
	/** 髋：`[twist, -spread, pitch]`（上游 `Pb`）。 */
	const hip = (side: "left" | "right"): readonly [number, number, number] => {
		const prefix = `${side}Hip`;
		return [
			radians(readAngle(controls, `${prefix}.twist`, limit)),
			neg(radians(readAngle(controls, `${prefix}.spread`, limit))),
			radians(readAngle(controls, `${prefix}.pitch`, limit)),
		];
	};
	/** 手/脚：`[twist, roll, pitch]`（上游 `Lb` / `Nb`）。 */
	const extremity = (prefix: string): readonly [number, number, number] => [
		radians(readAngle(controls, `${prefix}.twist`, limit)),
		radians(readAngle(controls, `${prefix}.roll`, limit)),
		radians(readAngle(controls, `${prefix}.pitch`, limit)),
	];
	/** 只能屈的关节：`[0, 0, -bend]`（上游 `g0`）。 */
	const bend = (channel: string): readonly [number, number, number] => [
		0,
		0,
		neg(radians(readAngle(controls, channel, limit))),
	];

	return {
		[rigBones.pelvis]: body("body"),
		[rigBones.spine1]: body("torso"),
		[rigBones.head]: head(),
		[rigBones.leftUpperArm]: shoulder("left"),
		[rigBones.rightUpperArm]: shoulder("right"),
		[rigBones.leftForearm]: bend("leftElbow.bend"),
		[rigBones.rightForearm]: bend("rightElbow.bend"),
		[rigBones.leftHand]: extremity("leftHand"),
		[rigBones.rightHand]: extremity("rightHand"),
		[rigBones.leftThigh]: hip("left"),
		[rigBones.rightThigh]: hip("right"),
		[rigBones.leftCalf]: bend("leftKnee.bend"),
		[rigBones.rightCalf]: bend("rightKnee.bend"),
		[rigBones.leftFoot]: extremity("leftFoot"),
		[rigBones.rightFoot]: extremity("rightFoot"),
	};
};

/**
 * 控制表 → 骨骼位移（模型单位，英寸）。上游 `aU()`：只有 `body.offsetY`，
 * 落在骨盆的 Z 轴上，乘 `METERS_TO_INCHES` 换成模型单位。
 */
export const rigOffsets = (
	controls: Controls,
): Record<string, readonly [number, number, number]> => {
	const value = controls[rigOffsetChannel] ?? 0;
	if (!Number.isFinite(value) || value === 0) return {};
	return { [rigBones.pelvis]: [0, 0, value * METERS_TO_INCHES] };
};
