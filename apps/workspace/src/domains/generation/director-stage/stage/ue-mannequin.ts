/**
 * UE4 人偶渲染层 —— 加载 `ue-mannequin-retopology.glb` 并按骨骼套姿势。
 *
 * 上游同一份模型做三件事（见 `spec/rig-bones.ts` 的表）：
 * 1. 克隆出一份独立场景（一个场景里可以有多个角色，材质也要各自独立才能单独改色）；
 * 2. 记住原始静止姿势，每次套姿势都先复位再叠加，避免多帧叠加漂移；
 * 3. 按体型缩放骨骼 + 整体缩放，最后把脚底对齐到地面。
 *
 * 与 `rig/mannequin.ts`（胶囊后备）的接口一致，场景构建层只按接口调用，
 * 换渲染路径不影响上层。加载失败一律返回 `null`，由调用方降级。
 *
 * 装配逻辑（快照、套姿势、贴地）都写成对任意 `Object3D` 生效的纯函数并导出，
 * 这样不必真的加载 700KB 模型就能测。
 */

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

import type { CharacterRenderer } from "../rig/mannequin";
import { jointAngleLimit } from "../spec/body-types";
import type { BodyTypeId } from "../spec/body-types";
import {
	bodyBoneScales,
	bodyRigScale,
	defaultArmPose,
	rigOffsets,
	rigRotations,
} from "../spec/rig-bones";

/** 模型地址：与上游同路径，静态放在 `public/director/models/`。 */
export const ueMannequinUrl = "/director/models/ue-mannequin-retopology.glb";

/** 材质名里的胸口 logo：上游刻意跳过它，改色时保留原样。 */
const chestLogoMaterial = "SK_Mannequin_M_UE4Man_ChestLogo";

/** UE 人偶：接口与胶囊人偶同形（`CharacterRenderer`），另加实测身高。 */
export interface UeMannequin extends CharacterRenderer {
	/** 站在地面上时的头顶高度（米），用于标签与取景。 */
	heightOf: () => number;
}

/** 静止姿势快照：位置 / 四元数 / 缩放各存一组数字。 */
export interface RestPose {
	position: [number, number, number];
	quaternion: [number, number, number, number];
	scale: [number, number, number];
}

const bonesOf = (root: THREE.Object3D): Map<string, THREE.Bone> => {
	const bones = new Map<string, THREE.Bone>();
	root.traverse((child) => {
		if ((child as THREE.Bone).isBone) bones.set(child.name, child as THREE.Bone);
	});
	return bones;
};

const isSkinnedMesh = (object: THREE.Object3D): object is THREE.SkinnedMesh =>
	(object as THREE.SkinnedMesh).isSkinnedMesh === true;

/**
 * 记下每根骨骼的静止姿势。
 *
 * 上游每次都从这份快照复位再叠加，否则多帧之间旋转会越叠越多（摆姿势会「漂」）。
 */
export const snapshotRig = (root: THREE.Object3D): Map<string, RestPose> => {
	const pose = new Map<string, RestPose>();
	for (const [name, bone] of bonesOf(root)) {
		pose.set(name, {
			position: [bone.position.x, bone.position.y, bone.position.z],
			quaternion: [bone.quaternion.x, bone.quaternion.y, bone.quaternion.z, bone.quaternion.w],
			scale: [bone.scale.x, bone.scale.y, bone.scale.z],
		});
	}
	return pose;
};

/**
 * 把骨骼树摆到「静止姿势 + 控制表」的状态。
 *
 * 顺序与上游一致：先复位到快照 → 叠体型骨骼缩放 → 叠位移 → 叠用户旋转 → 叠默认手臂姿势。
 * 缩放与位移都基于快照值计算，因此重复调用不会累积。
 */
export const applyRigPose = (
	root: THREE.Object3D,
	options: {
		bodyType: BodyTypeId;
		controls: Readonly<Record<string, number>>;
		rest: Map<string, RestPose>;
	},
): void => {
	const rotations = rigRotations(options.controls, jointAngleLimit(options.bodyType));
	const offsets = rigOffsets(options.controls);
	const scales = bodyBoneScales(options.bodyType);
	for (const [name, bone] of bonesOf(root)) {
		const pose = options.rest.get(name);
		if (!pose) continue;
		bone.position.set(...pose.position);
		bone.quaternion.set(...pose.quaternion);
		bone.scale.set(...pose.scale);

		const offset = offsets[name];
		if (offset) {
			bone.position.set(
				pose.position[0] + offset[0],
				pose.position[1] + offset[1],
				pose.position[2] + offset[2],
			);
		}
		const scale = scales[name];
		if (scale) {
			bone.scale.set(pose.scale[0] * scale[0], pose.scale[1] * scale[1], pose.scale[2] * scale[2]);
		}
		const rotation = rotations[name];
		if (rotation) {
			bone.quaternion.multiply(
				new THREE.Quaternion().setFromEuler(
					new THREE.Euler(rotation[0], rotation[1], rotation[2], "XYZ"),
				),
			);
		}
		const base = defaultArmPose[name];
		if (base) {
			bone.quaternion.multiply(
				new THREE.Quaternion().setFromEuler(new THREE.Euler(base[0], base[1], base[2], "XYZ")),
			);
		}
	}
	root.updateMatrixWorld(true);
};

/**
 * 把包围盒底面对齐到 `y = 0`，返回贴地后的头顶高度。
 *
 * 模型自带单位缩放和旋转，脚底未必在原点；不贴地的话角色会悬空或陷进地面。
 * 迭代几次是因为平移后包围盒需要重新计算（子级变换会变）。
 */
export const alignToGround = (root: THREE.Object3D): number => {
	const box = new THREE.Box3();
	for (let attempt = 0; attempt < 5; attempt += 1) {
		root.updateMatrixWorld(true);
		box.setFromObject(root);
		const bottom = box.isEmpty() || !Number.isFinite(box.min.y) ? 0 : -box.min.y;
		if (Math.abs(bottom) < 1e-5) break;
		root.position.y += bottom;
	}
	root.updateMatrixWorld(true);
	box.setFromObject(root);
	return Number.isFinite(box.max.y) ? box.max.y : 0;
};

/** 单例加载：同一个 GLB 只解析一次，多个角色共用这份原始场景。 */
let cachedScene: Promise<THREE.Group | null> | null = null;

/**
 * 有没有可以解析相对路径的页面环境。
 *
 * 单元测试跑在 node 里，没有 origin，相对 URL 会在加载器内部抛 `Invalid URL`；
 * 这不是业务错误，直接按「没有模型」处理，让调用方走胶囊后备。
 */
const canLoadFromOrigin = (): boolean =>
	typeof window !== "undefined" && Boolean(window.location?.origin);

const loadScene = (): Promise<THREE.Group | null> => {
	cachedScene ??= new Promise<THREE.Group | null>((resolve) => {
		if (!canLoadFromOrigin()) {
			resolve(null);
			return;
		}
		try {
			new GLTFLoader().load(
				ueMannequinUrl,
				(gltf) => resolve(gltf.scene),
				undefined,
				() => resolve(null),
			);
		} catch {
			resolve(null);
		}
	});
	return cachedScene;
};

/** 预加载：打开导演台时先热一下，避免第一次添加角色时才拉 700KB。 */
export const preloadUeMannequin = (): void => {
	void loadScene();
};

/**
 * 造一个 UE 人偶。模型加载失败时解析为 `null`，调用方降级到胶囊人偶。
 */
export const createUeMannequin = async (options: {
	bodyType: BodyTypeId;
	color: string;
	controls?: Readonly<Record<string, number>>;
}): Promise<UeMannequin | null> => {
	const source = await loadScene();
	if (!source) return null;

	const model = cloneSkinned(source);
	const root = new THREE.Group();
	root.name = `ue-mannequin-${options.bodyType}`;
	root.add(model);

	if (bonesOf(model).size === 0) return null;
	const rest = snapshotRig(model);

	const materials: THREE.Material[] = [];
	model.traverse((child) => {
		child.frustumCulled = false;
		if (!isSkinnedMesh(child)) return;
		child.castShadow = true;
		child.receiveShadow = true;
		const origin = Array.isArray(child.material) ? child.material : [child.material];
		const cloned = origin.map((material) => {
			const copy = material.clone();
			materials.push(copy);
			return copy;
		});
		child.material = Array.isArray(child.material) ? cloned : cloned[0];
	});

	const paint = (color: string) => {
		const next = new THREE.Color(color);
		for (const material of materials) {
			if (material.name === chestLogoMaterial) continue;
			if (material instanceof THREE.MeshStandardMaterial) {
				material.color.copy(next);
				material.roughness = 0.68;
				material.metalness = 0.04;
				material.needsUpdate = true;
			}
		}
	};

	const applyPose = (controls: Readonly<Record<string, number>>) => {
		applyRigPose(model, { bodyType: options.bodyType, controls, rest });
	};

	const rigScale = bodyRigScale(options.bodyType);
	root.scale.set(...rigScale);

	applyPose(options.controls ?? {});
	paint(options.color);
	// `alignToGround` 返回的是世界空间包围盒顶高，已含整体缩放，不要再乘一次。
	const height = alignToGround(root);

	return {
		root,
		applyPose,
		setColor: paint,
		setVisible: (visible) => {
			root.visible = visible;
		},
		heightOf: () => height,
		dispose: () => {
			for (const material of materials) material.dispose();
			// 几何与贴图来自共用的原始场景，不能在这里释放，否则第二个角色会变成空壳。
		},
	};
};
