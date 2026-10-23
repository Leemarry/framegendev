/**
 * 骨架与姿势求值 —— 角色系统的纯数学层，不依赖 three.js。
 *
 * 上游人偶的姿势是一张 `关节.通道 -> 角度` 的扁平表（见 `spec/poses.ts`）。
 * 这里负责把那张表翻译成「每个关节的欧拉角」和「整体升降」，渲染层只做搬运。
 *
 * ## 角度约定（度，右手系，Y 向上，角色面朝 +Z）
 *
 * | 通道 | 含义 | 落到关节 |
 * | --- | --- | --- |
 * | `body.pitch/yaw/roll` | 整体前倾/转身/侧倾 | 根关节 X/Y/Z |
 * | `torso.pitch/yaw/roll` | 上身前倾/扭转/侧倾 | 脊椎下段 X/Y/Z |
 * | `head.pitch/yaw/roll` | 点头/转头/歪头 | 颈 X/Y/Z |
 * | `*.Shoulder.pitch` | 前举 | X，取负号（正角度向前抬） |
 * | `*.Shoulder.spread` | 外展 | Z，取负号（正角度远离身体） |
 * | `*.Shoulder.twist` | 大臂自转 | Y |
 * | `*.Elbow.bend` | 屈肘 | X，取负号 |
 * | `*.Hip.pitch` | 前抬腿 | X，取负号 |
 * | `*.Hip.spread` | 外展腿 | Z，取负号 |
 * | `*.Hip.twist` | 腿部自转 | Y |
 * | `*.Knee.bend` | 屈膝 | X，取正号 |
 * | `*.Foot.pitch/roll` | 勾脚/翻脚 | X / Z |
 * | `*.Hand.pitch/roll/twist` | 手腕三向 | X / Z / Y |
 *
 * 左右不做代码镜像：预设本身左右符号相反（如 T 型左 −70、右 +70），
 * 因此同一条公式套到两侧即可，少一层容易写错的分支。
 *
 * 全部角度按 `jointAngleLimit()` 夹紧（二头身 58°、儿童 72°、其余 90°）。
 * `body.offsetY` 是位移通道，直接加到根关节高度，不参与角度夹紧。
 */

import type { BodyProportions } from "../spec/body-types";
import { jointAngleLimit } from "../spec/body-types";
import type { Vec3 } from "../spec/types";

/** 关节名。渲染层按同一份名字建节点，两边不要各写一遍字符串。 */
export type JointName =
	| "root"
	| "torso"
	| "neck"
	| "leftShoulder"
	| "rightShoulder"
	| "leftElbow"
	| "rightElbow"
	| "leftWrist"
	| "rightWrist"
	| "leftHip"
	| "rightHip"
	| "leftKnee"
	| "rightKnee"
	| "leftAnkle"
	| "rightAnkle";

/** 每个关节相对父关节的静止位置（米），由素体比例推导。 */
export type JointOffsets = Record<JointName, Vec3>;

/** 每个关节的欧拉角（度，XYZ 顺序）。 */
export type JointRotations = Record<JointName, Vec3>;

/**
 * 上游算好的一串锚点高度与偏移（米）。`skeleton` 与 `mannequin` 都从这里取数，
 * 避免两处各推一遍公式、越改越偏。
 *
 * 除 `hipY` 是根关节的绝对高度外，其余都是**相对髋部**的局部高度：上游把躯干放在
 * 一个不带位置的旋转组里，所以腰部、胸、颈、头的锚点都以髋为原点。
 * 公式逐条对齐上游 `M5` 装配函数，注释里的字母就是上游的临时变量名。
 */
export interface RigAnchors {
	/** 根关节高度（绝对）。 */
	hipY: number;
	/** 腰段中心（`S`）。 */
	abdomenY: number;
	/** 胸段中心（`E`）。 */
	chestY: number;
	/** 颈根（`T`）。 */
	neckY: number;
	/** 头心（`R`）。 */
	headY: number;
	/** 肩球高度（`I`）。 */
	shoulderBallY: number;
	/** 手臂根高度（`N`）。 */
	armRootY: number;
	/** 肘（`F`，相对肩，负值向下）。 */
	elbowY: number;
	/** 腕（`P`，相对肘）。 */
	wristY: number;
	/** 手心（`z`，相对腕）。 */
	handY: number;
	/** 髋球高度（`k`）。 */
	hipBallY: number;
	/** 腿根高度（`B`）。 */
	legRootY: number;
	/** 膝（`q`，相对腿根）。 */
	kneeY: number;
	/** 踝（`ae`，相对膝）。 */
	ankleY: number;
	/** 脚心（`xe`，相对踝）。 */
	footY: number;
}

/**
 * 由素体比例推全部锚点。
 *
 * 数值全部来自上游装配函数：腰 `S = hipY + pelvisRadius*.6 + torsoLowerHeight*.5`、
 * 胸 `E = S + torsoLowerHeight*.5 + torsoUpperHeight*.5 + torsoUpperRadius*.1` …… 照抄，
 * 不要按「看起来合适」改数字，否则和 UE 人偶的比例对不上。
 */
export const rigAnchors = (proportions: BodyProportions): RigAnchors => {
	const { hipY } = proportions;
	const abdomenY = hipY + proportions.pelvisRadius * 0.6 + proportions.torsoLowerHeight * 0.5;
	const chestY =
		abdomenY +
		proportions.torsoLowerHeight * 0.5 +
		proportions.torsoUpperHeight * 0.5 +
		proportions.torsoUpperRadius * 0.1;
	const neckY =
		chestY +
		proportions.torsoUpperHeight * 0.5 +
		proportions.neckHeight * 0.5 +
		proportions.torsoUpperRadius * 0.2;
	const headY = neckY + proportions.neckHeight * 0.5 + proportions.headRadius * 0.75;
	const shoulderBallY =
		chestY + proportions.torsoUpperHeight * 0.16 + proportions.shoulderRadius * 0.4;
	const armRootY = shoulderBallY - proportions.shoulderRadius * 0.55;
	const elbowY = -(
		proportions.upperArmLength +
		proportions.upperArmRadius +
		proportions.elbowRadius
	);
	const wristY = -(proportions.forearmLength + proportions.forearmRadius + proportions.wristRadius);
	const handY = wristY - proportions.handRadius - 0.05;
	const hipBallY = hipY - proportions.pelvisRadius * 0.15;
	const legRootY = hipY - proportions.pelvisRadius * 0.35;
	const kneeY = -(proportions.thighLength + proportions.thighRadius + proportions.kneeRadius);
	const ankleY = -(proportions.calfLength + proportions.calfRadius + proportions.ankleRadius);
	const footY = ankleY - proportions.footRadius - 0.045;
	return {
		hipY,
		abdomenY,
		chestY,
		neckY,
		headY,
		shoulderBallY,
		armRootY,
		elbowY,
		wristY,
		handY,
		hipBallY,
		legRootY,
		kneeY,
		ankleY,
		footY,
	};
};

/**
 * 站立静止时的关节挂点：手臂自然下垂、双脚分开面朝 +Z。
 *
 * 横向位置用**整条**肩宽与腿间距（不是一半）：上游把左右肢体直接放在
 * `±shoulderWidth` / `±legSpread`，用一半会让肩膀和骨盆明显变窄。
 * 左侧取 +X：本项目既有姿势表（`spec/poses.ts`）按这个符号写，改符号会让所有预设镜像。
 */
export const restJointOffsets = (proportions: BodyProportions): JointOffsets => {
	const anchors = rigAnchors(proportions);
	const shoulderX = proportions.shoulderWidth;
	const hipX = proportions.legSpread;
	return {
		root: [0, anchors.hipY, 0],
		// 躯干组不带位置：躯干旋转绕髋部转，与上游一致。
		torso: [0, 0, 0],
		neck: [0, anchors.neckY - anchors.hipY, 0],
		leftShoulder: [shoulderX, anchors.armRootY - anchors.hipY, 0],
		rightShoulder: [-shoulderX, anchors.armRootY - anchors.hipY, 0],
		leftElbow: [0, anchors.elbowY, 0],
		rightElbow: [0, anchors.elbowY, 0],
		leftWrist: [0, anchors.wristY, 0],
		rightWrist: [0, anchors.wristY, 0],
		leftHip: [hipX, anchors.legRootY - anchors.hipY, 0],
		rightHip: [-hipX, anchors.legRootY - anchors.hipY, 0],
		leftKnee: [0, anchors.kneeY, 0],
		rightKnee: [0, anchors.kneeY, 0],
		leftAnkle: [0, anchors.ankleY, 0],
		rightAnkle: [0, anchors.ankleY, 0],
	};
};

/** 关节名全表，顺序即层级顺序（父在前）。 */
export const jointNames: readonly JointName[] = [
	"root",
	"torso",
	"neck",
	"leftShoulder",
	"rightShoulder",
	"leftElbow",
	"rightElbow",
	"leftWrist",
	"rightWrist",
	"leftHip",
	"rightHip",
	"leftKnee",
	"rightKnee",
	"leftAnkle",
	"rightAnkle",
];

/** 关节层级：父关节名（`null` 表示根）。 */
export const jointParents: Record<JointName, JointName | null> = {
	root: null,
	torso: "root",
	neck: "torso",
	leftShoulder: "torso",
	rightShoulder: "torso",
	leftElbow: "leftShoulder",
	rightElbow: "rightShoulder",
	leftWrist: "leftElbow",
	rightWrist: "rightElbow",
	leftHip: "root",
	rightHip: "root",
	leftKnee: "leftHip",
	rightKnee: "rightHip",
	leftAnkle: "leftKnee",
	rightAnkle: "rightKnee",
};

/** 位移通道：不夹角度，直接改根关节高度。 */
export const bodyOffsetChannel = "body.offsetY";

const zero = (): Vec3 => [0, 0, 0];

const emptyRotations = (): JointRotations =>
	Object.fromEntries(jointNames.map((name) => [name, zero()])) as JointRotations;

const clampAngle = (value: number, limit: number): number => {
	if (!Number.isFinite(value)) return 0;
	return Math.min(limit, Math.max(-limit, value));
};

/** 取反，但把 −0 归成 0：避免 `-0` 在等值比较和快照里制造噪声。 */
const neg = (value: number): number => (value === 0 ? 0 : -value);

/**
 * 把控制表翻译成关节欧拉角。
 *
 * 未知通道一律忽略（历史数据里可能有已下线的通道），不做「猜一个关节」的兜底，
 * 避免把旧姿势解读成完全不同的动作。
 */
export const evaluateJoints = (
	controls: Readonly<Record<string, number>>,
	bodyTypeId: string | undefined,
): JointRotations => {
	const limit = jointAngleLimit(bodyTypeId);
	const rotations = emptyRotations();
	const read = (channel: string): number => clampAngle(controls[channel] ?? 0, limit);

	const [bodyPitch, bodyYaw, bodyRoll] = [read("body.pitch"), read("body.yaw"), read("body.roll")];
	rotations.root = [bodyPitch, bodyYaw, bodyRoll];

	const [torsoPitch, torsoYaw, torsoRoll] = [
		read("torso.pitch"),
		read("torso.yaw"),
		read("torso.roll"),
	];
	rotations.torso = [torsoPitch, torsoYaw, torsoRoll];

	const [headPitch, headYaw, headRoll] = [read("head.pitch"), read("head.yaw"), read("head.roll")];
	rotations.neck = [headPitch, headYaw, headRoll];

	for (const side of ["left", "right"] as const) {
		const shoulder: JointName = `${side}Shoulder`;
		const elbow: JointName = `${side}Elbow`;
		const wrist: JointName = `${side}Wrist`;
		const hip: JointName = `${side}Hip`;
		const knee: JointName = `${side}Knee`;
		const ankle: JointName = `${side}Ankle`;
		rotations[shoulder] = [
			neg(read(`${shoulder}.pitch`)),
			read(`${shoulder}.twist`),
			neg(read(`${shoulder}.spread`)),
		];
		rotations[elbow] = [neg(read(`${elbow}.bend`)), 0, 0];
		rotations[wrist] = [read(`${wrist}.pitch`), read(`${wrist}.twist`), read(`${wrist}.roll`)];
		rotations[hip] = [neg(read(`${hip}.pitch`)), read(`${hip}.twist`), neg(read(`${hip}.spread`))];
		rotations[knee] = [read(`${knee}.bend`), 0, 0];
		rotations[ankle] = [read(`${ankle}.pitch`), 0, read(`${ankle}.roll`)];
	}

	return rotations;
};

/** 根关节的整体升降（米）：蹲下、跪姿靠它把身体压下去。 */
export const bodyOffsetY = (controls: Readonly<Record<string, number>>): number => {
	const value = controls[bodyOffsetChannel];
	return typeof value === "number" && Number.isFinite(value) ? value : 0;
};

/**
 * 某个通道是否是骨架的旋转通道。渲染层与测试共用，避免各处重复写正则。
 */
const channelPattern =
	/^(body|torso|head)\.(pitch|yaw|roll)$|^(left|right)(Shoulder|Elbow|Hip|Knee|Foot|Hand)\.(pitch|yaw|roll|spread|twist|bend)$/;

export const isJointChannel = (channel: string): boolean => channelPattern.test(channel);

/** 合法姿势通道 = 旋转通道 + 位移通道。预设表里的键必须全部满足它。 */
export const isPoseChannel = (channel: string): boolean =>
	channel === bodyOffsetChannel || isJointChannel(channel);
