/**
 * 人偶网格构建 —— 按素体比例程序化拼装，不依赖任何外部模型文件。
 *
 * 这是**后备渲染路径**：正常情况角色用 `stage/ue-mannequin.ts` 的 UE4 人偶网格，
 * 只有模型加载失败时才回落到这里，保证导演台不会因为一个资源缺失就空白。
 *
 * 分工：`skeleton.ts` 只算数（锚点、关节挂点、欧拉角），本文件负责把数字变成 three 对象。
 * 换渲染方式时只需要替换这一层。
 *
 * 造型与上游的胶囊版本逐个部件对齐（接缝环、面部凸起、手指、脚趾帽都不能少），
 * 参数名沿用上游临时变量，便于和 `index-*.js` 里的装配函数对照。
 */

import * as THREE from "three";

import { bodyTypeOf } from "../spec/body-types";
import type { BodyTypeId } from "../spec/body-types";
import { defaultArmPose } from "../spec/rig-bones";
import type { Vec3 } from "../spec/types";
import {
	bodyOffsetY,
	evaluateJoints,
	jointNames,
	jointParents,
	restJointOffsets,
	rigAnchors,
	type JointName,
} from "./skeleton";

const DEG = Math.PI / 180;

/** 人偶的核心接口：场景层只依赖这几个方法，两条渲染路径都可以满足。 */
export interface CharacterRenderer {
	/** 根组：位置与朝向由场景对象决定，姿势只改内部关节。 */
	root: THREE.Group;
	/** 套用一张姿势控制表（空表 = 站立静止）。 */
	applyPose: (controls: Readonly<Record<string, number>>) => void;
	/** 换配色。 */
	setColor: (color: string) => void;
	/** 场景树「眼睛」开关。 */
	setVisible: (visible: boolean) => void;
	/**
	 * 头顶高度（米），用来把名字牌放到头上方。
	 *
	 * 可选：不同渲染器量法不同（网格量包围盒、胶囊查表），没有就退回固定高度。
	 */
	heightOf?: () => number;
	/** 释放几何与材质；角色被删除时必须调用。 */
	dispose: () => void;
}

/** 可渲染的人偶：根组 + 关节表 + 姿势/外观接口。 */
export interface Mannequin extends CharacterRenderer {
	/** 关节组，键与 `skeleton.ts` 的 `JointName` 一致。 */
	joints: Record<JointName, THREE.Object3D>;
}

/**
 * 造一个人偶。
 *
 * `controls` 为空时是站立静止姿态；带控制表则直接摆好 —— 因此「新建角色」与
 * 「切换姿势」走同一条路径，不需要两套初始化代码。
 */
export const createMannequin = (options: {
	bodyType: BodyTypeId;
	color: string;
	controls?: Readonly<Record<string, number>>;
}): Mannequin => {
	const { proportions } = bodyTypeOf(options.bodyType);
	const anchors = rigAnchors(proportions);
	/** 皮肤材质：`setColor` 只改这一份。 */
	const skin = new THREE.MeshStandardMaterial({
		color: options.color,
		roughness: 0.68,
		metalness: 0.04,
	});
	/** 眼睛、嘴与接缝用深色，不参与换色。 */
	const shade = new THREE.MeshStandardMaterial({
		color: "#070A0F",
		roughness: 0.82,
		metalness: 0.02,
	});
	const geometries: THREE.BufferGeometry[] = [];

	/** 统一的建网格入口：登记几何、开阴影、挂到父节点。 */
	const part = (
		geometry: THREE.BufferGeometry,
		parent: THREE.Object3D,
		material: THREE.Material = skin,
	): THREE.Mesh => {
		geometries.push(geometry);
		const mesh = new THREE.Mesh(geometry, material);
		mesh.castShadow = true;
		mesh.receiveShadow = true;
		parent.add(mesh);
		return mesh;
	};

	/** 胶囊段（上游 `xc`）：`position.y` 由调用方给定，长度不含两端半球。 */
	const capsule = (
		radius: number,
		length: number,
		parent: THREE.Object3D,
		position: Vec3 = [0, 0, 0],
		scale: Vec3 = [1, 1, 1],
	): THREE.Mesh => {
		const mesh = part(new THREE.CapsuleGeometry(radius, length, 12, 22), parent);
		mesh.position.set(...position);
		mesh.scale.set(...scale);
		return mesh;
	};

	/** 关节球（上游 `uo`）。 */
	const ball = (
		radius: number,
		parent: THREE.Object3D,
		position: Vec3 = [0, 0, 0],
		scale: Vec3 = [1, 1, 1],
		material: THREE.Material = skin,
		segments = 18,
	): THREE.Mesh => {
		const mesh = part(new THREE.SphereGeometry(radius, segments, segments), parent, material);
		mesh.position.set(...position);
		mesh.scale.set(...scale);
		return mesh;
	};

	/** 接缝环（上游 `torusGeometry`）：贴在腰/胸的胶囊表面，做出分件感。 */
	const seam = (
		radius: number,
		tube: number,
		parent: THREE.Object3D,
		position: Vec3,
		scale: Vec3,
	): THREE.Mesh => {
		const mesh = part(new THREE.TorusGeometry(radius, tube, 8, 40), parent, shade);
		mesh.position.set(...position);
		mesh.rotation.set(Math.PI / 2, 0, 0);
		mesh.scale.set(...scale);
		return mesh;
	};

	const root = new THREE.Group();
	root.name = "mannequin";

	// 1) 按层级建关节组：父关节一定先于子关节，`jointNames` 已保证顺序。
	const offsets = restJointOffsets(proportions);
	const joints = {} as Record<JointName, THREE.Object3D>;
	for (const name of jointNames) {
		const joint = new THREE.Group();
		joint.name = name;
		joint.position.set(...offsets[name]);
		joints[name] = joint;
		const parent = jointParents[name];
		(parent ? joints[parent] : root).add(joint);
	}

	const jointScale: Vec3 = [
		proportions.jointRadiusScale,
		proportions.jointRadiusScale,
		proportions.jointRadiusScale,
	];

	// 2) 躯干：骨盆球 + 腰段 + 胸段，两段各带一道接缝环。
	ball(proportions.pelvisRadius, joints.root, [0, 0, 0], proportions.pelvisScale, skin, 24);
	const abdomenY = anchors.abdomenY - anchors.hipY;
	capsule(
		proportions.torsoLowerRadius,
		proportions.torsoLowerHeight,
		joints.torso,
		[0, abdomenY, 0],
		proportions.torsoLowerScale,
	);
	seam(
		proportions.torsoLowerRadius * proportions.torsoLowerScale[0] * 0.92,
		Math.max(proportions.torsoLowerRadius * 0.026, 0.005),
		joints.torso,
		[0, abdomenY - proportions.torsoLowerHeight * 0.46, 0],
		[1, proportions.torsoLowerScale[2] / proportions.torsoLowerScale[0], 1],
	);
	const chestY = anchors.chestY - anchors.hipY;
	capsule(
		proportions.torsoUpperRadius,
		proportions.torsoUpperHeight,
		joints.torso,
		[0, chestY, 0],
		proportions.torsoUpperScale,
	);
	seam(
		proportions.torsoUpperRadius * proportions.torsoUpperScale[0] * 0.78,
		Math.max(proportions.torsoUpperRadius * 0.028, 0.006),
		joints.torso,
		[0, chestY - proportions.torsoUpperHeight * 0.38, 0],
		[1, proportions.torsoUpperScale[2] / proportions.torsoUpperScale[0], 1],
	);

	// 3) 肩球挂在躯干上（不跟着手臂转），手臂根单独在下面。
	const shoulderBallY = anchors.shoulderBallY - anchors.hipY;
	const shoulderBallX = proportions.shoulderWidth * 0.86;
	ball(proportions.shoulderRadius, joints.torso, [shoulderBallX, shoulderBallY, 0], jointScale);
	ball(proportions.shoulderRadius, joints.torso, [-shoulderBallX, shoulderBallY, 0], jointScale);

	// 4) 颈与头：颈柱 + 头球 + 面部凸起 + 五官。
	const neck = part(
		new THREE.CylinderGeometry(
			proportions.neckRadius * 0.9,
			proportions.neckRadius,
			proportions.neckHeight,
			18,
		),
		joints.neck,
	);
	neck.position.set(0, 0, 0);

	const headGroup = new THREE.Group();
	headGroup.name = "head";
	headGroup.position.set(0, proportions.neckHeight * 0.5 + proportions.headRadius * 0.75, 0);
	joints.neck.add(headGroup);
	ball(proportions.headRadius, headGroup, [0, 0, 0], proportions.headScale, skin, 28);

	const faceZ = proportions.faceOffsetZ;
	ball(
		proportions.headRadius * 0.38,
		headGroup,
		[0, -proportions.headRadius * 0.08, faceZ],
		[0.7, 0.52, 0.25],
		skin,
		16,
	);
	const eyeY = proportions.headRadius * 0.16;
	const eyeX = proportions.headRadius * 0.26;
	const eyeZ = faceZ + proportions.headRadius * 0.08;
	ball(proportions.eyeRadius, headGroup, [eyeX, eyeY, eyeZ], [1, 0.58, 0.32], shade, 10);
	ball(proportions.eyeRadius, headGroup, [-eyeX, eyeY, eyeZ], [1, 0.58, 0.32], shade, 10);
	ball(
		proportions.headRadius * 0.11,
		headGroup,
		[0, -proportions.headRadius * 0.04, eyeZ + proportions.headRadius * 0.05],
		proportions.noseScale,
		skin,
		12,
	);
	ball(
		proportions.headRadius * 0.12,
		headGroup,
		[0, -proportions.headRadius * 0.24, eyeZ + proportions.headRadius * 0.025],
		proportions.mouthScale,
		shade,
		12,
	);

	// 5) 四肢：上臂→肘→前臂→腕→手，大腿→膝→小腿→踝→脚。
	for (const side of ["left", "right"] as const) {
		/** 左在 +X、右在 −X（与 `spec/poses.ts` 的符号约定一致）。 */
		const sign = side === "left" ? 1 : -1;
		const shoulder = joints[`${side}Shoulder` as JointName];
		const elbow = joints[`${side}Elbow` as JointName];
		const wrist = joints[`${side}Wrist` as JointName];
		const hip = joints[`${side}Hip` as JointName];
		const knee = joints[`${side}Knee` as JointName];
		const ankle = joints[`${side}Ankle` as JointName];

		capsule(proportions.upperArmRadius, proportions.upperArmLength, shoulder, [
			0,
			-(proportions.upperArmLength * 0.5 + proportions.upperArmRadius),
			0,
		]);
		ball(proportions.elbowRadius, elbow, [0, 0, 0], jointScale);
		capsule(proportions.forearmRadius, proportions.forearmLength, elbow, [
			0,
			-(proportions.forearmLength * 0.5 + proportions.forearmRadius),
			0,
		]);
		ball(proportions.wristRadius, wrist, [0, 0, 0], jointScale);

		// 手：掌心球 + 拇指 + 四指，缩放手心由 handScale 决定。
		const handGroup = new THREE.Group();
		handGroup.name = `${side}Hand`;
		handGroup.position.set(0, anchors.handY, 0.02);
		wrist.add(handGroup);
		ball(proportions.handRadius, handGroup, [0, 0, 0], proportions.handScale, skin, 18);
		const thumb = part(
			new THREE.CapsuleGeometry(
				proportions.handRadius * 0.24,
				proportions.handRadius * 0.62,
				8,
				12,
			),
			handGroup,
		);
		thumb.position.set(
			sign * proportions.handRadius * 0.76,
			-proportions.handRadius * 0.12,
			proportions.handRadius * 0.36,
		);
		thumb.rotation.set(0.18, 0, sign * 0.72);
		thumb.scale.set(0.58, 0.85, 0.52);
		const fingers = part(
			new THREE.CapsuleGeometry(proportions.handRadius * 0.34, proportions.handRadius * 0.7, 8, 12),
			handGroup,
		);
		fingers.position.set(0, -proportions.handRadius * 0.44, proportions.handRadius * 0.22);
		fingers.rotation.set(0.18, 0, 0);
		fingers.scale.set(1.12, 0.56, 0.48);

		// 髋球挂在根上（不跟着躯干转），腿根在下面。
		ball(
			proportions.thighRadius * 1.08,
			joints.root,
			[sign * proportions.legSpread, anchors.hipBallY - anchors.hipY, 0],
			jointScale,
		);

		capsule(proportions.thighRadius, proportions.thighLength, hip, [
			0,
			-(proportions.thighLength * 0.5 + proportions.thighRadius),
			0,
		]);
		ball(proportions.kneeRadius, knee, [0, 0, 0], jointScale);
		capsule(proportions.calfRadius, proportions.calfLength, knee, [
			0,
			-(proportions.calfLength * 0.5 + proportions.calfRadius),
			0,
		]);
		ball(proportions.ankleRadius, ankle, [0, 0, 0], jointScale);

		// 脚：横放的胶囊 + 脚趾帽，长度沿 +Z（前方）。
		const footGroup = new THREE.Group();
		footGroup.name = `${side}Foot`;
		footGroup.position.set(0, anchors.footY, proportions.footRadius * 0.74);
		ankle.add(footGroup);
		const foot = part(
			new THREE.CapsuleGeometry(proportions.footRadius, proportions.footLength, 12, 18),
			footGroup,
		);
		foot.rotation.set(Math.PI / 2, 0, 0);
		foot.scale.set(...proportions.footScale);
		ball(
			proportions.footRadius,
			footGroup,
			[0, -proportions.footRadius * 0.04, proportions.footLength * 0.48],
			[
				proportions.footScale[0] * 0.92,
				proportions.footScale[1] * 0.72,
				proportions.footScale[2] * 0.48,
			],
			skin,
			16,
		);
	}

	// 6) 姿势：只改关节旋转与根高度。
	const baseY = offsets.root[1];
	/** 手臂微曲的基线（上游 `sU`）：笔直下垂会显得僵硬。 */
	const armBase = (name: JointName): Vec3 | undefined => {
		const bone =
			name === "leftShoulder" || name === "rightShoulder"
				? name === "leftShoulder"
					? "leftUpperArm"
					: "rightUpperArm"
				: name === "leftElbow" || name === "rightElbow"
					? name === "leftElbow"
						? "leftForearm"
						: "rightForearm"
					: undefined;
		if (!bone) return undefined;
		const pose = defaultArmPose[bone];
		return pose ? [pose[0] / DEG, pose[1] / DEG, pose[2] / DEG] : undefined;
	};
	const applyPose: Mannequin["applyPose"] = (controls) => {
		const rotations = evaluateJoints(controls, options.bodyType);
		for (const name of jointNames) {
			const [x, y, z] = rotations[name];
			const base = armBase(name);
			joints[name].rotation.set(
				(x + (base?.[0] ?? 0)) * DEG,
				(y + (base?.[1] ?? 0)) * DEG,
				(z + (base?.[2] ?? 0)) * DEG,
				"XYZ",
			);
		}
		root.position.y = baseY + bodyOffsetY(controls);
	};

	applyPose(options.controls ?? {});

	return {
		root,
		joints,
		applyPose,
		setColor: (color) => {
			skin.color.set(color);
		},
		setVisible: (visible) => {
			root.visible = visible;
		},
		// 胶囊人偶没有包围盒可量，直接用素体表里的标签锚点（本来就是按比例算的头高）。
		heightOf: () => bodyTypeOf(options.bodyType).labelAnchorY,
		dispose: () => {
			for (const geometry of geometries) geometry.dispose();
			skin.dispose();
			shade.dispose();
		},
	};
};
