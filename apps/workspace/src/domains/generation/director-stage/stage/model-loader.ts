/**
 * 模型文件加载 —— FBX / OBJ → three 对象。
 *
 * 加载后统一做归一化：缩放到「真人高度」、水平居中、底面贴地。
 * 不归一化的话，不同来源的模型导进来会一个顶到天花板、一个只有脚趾大，
 * 用户每次都得手动调，等于没导入。
 */

import * as THREE from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";

import type { ModelFileKind } from "../model/asset-store";

/** 归一化后的模型高度（米），与程序化人偶同量级。 */
export const normalizedModelHeight = 1.8;

/** 递归释放几何体与材质；贴图由材质释放时一并处理。 */
export const disposeObject3D = (object: THREE.Object3D): void => {
	object.traverse((child) => {
		if (!(child instanceof THREE.Mesh)) return;
		child.geometry.dispose();
		const materials = Array.isArray(child.material) ? child.material : [child.material];
		for (const material of materials) {
			for (const value of Object.values(material)) {
				if (value instanceof THREE.Texture) value.dispose();
			}
			material.dispose();
		}
	});
};

/**
 * 归一化：等比缩放到 `normalizedModelHeight`，水平居中，底面落到 y=0。
 *
 * 返回一层 Group 作为外壳：调用方只需要管理这一个对象，
 * 内部的缩放与偏移都收在壳里，外部再设置位置/旋转不会被归一化抵消。
 */
export const normalizeModel = (object: THREE.Object3D): THREE.Group => {
	const wrapper = new THREE.Group();
	wrapper.add(object);

	const box = new THREE.Box3().setFromObject(object);
	const size = new THREE.Vector3();
	box.getSize(size);
	if (size.y > 1e-6) object.scale.multiplyScalar(normalizedModelHeight / size.y);

	// 缩放后重新量一次，否则偏移量还是缩放前的。
	const scaled = new THREE.Box3().setFromObject(object);
	object.position.x -= (scaled.min.x + scaled.max.x) / 2;
	object.position.z -= (scaled.min.z + scaled.max.z) / 2;
	object.position.y -= scaled.min.y;

	object.traverse((child) => {
		if (child instanceof THREE.Mesh) {
			child.castShadow = true;
			child.receiveShadow = true;
		}
	});

	wrapper.userData.disposeModel = () => disposeObject3D(wrapper);
	return wrapper;
};

/** 统计网格数量 —— 判断解析是否真的拿到了模型。 */
export const meshCountOf = (object: THREE.Object3D): number => {
	let count = 0;
	object.traverse((child) => {
		if (child instanceof THREE.Mesh) count += 1;
	});
	return count;
};

/**
 * 从字节加载模型。
 *
 * FBX 是二进制、OBJ 是文本：这里按扩展名分别处理。
 * 解析结果没有网格就抛错，由调用方标成「模型缺失」，不静默给个空模型。
 */
/**
 * 异步加载：GLB 是异步解析的（GLTFLoader 走 Promise），FBX/OBJ 是同步的。
 *
 * 调用方统一走这个入口，就不用为格式分叉两套加载流程。
 */
export const loadModelFromBufferAsync = async (
	kind: ModelFileKind,
	buffer: ArrayBuffer,
): Promise<THREE.Object3D> => {
	if (kind !== "glb") return loadModelFromBuffer(kind, buffer);
	const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
		new GLTFLoader().parse(buffer, "", resolve, reject);
	});
	const object = gltf.scene;
	if (meshCountOf(object) === 0) {
		throw new Error("模型文件里没有可显示的网格，请确认文件未损坏且格式正确");
	}
	return normalizeModel(object);
};

export const loadModelFromBuffer = (kind: ModelFileKind, buffer: ArrayBuffer): THREE.Object3D => {
	const object =
		kind === "fbx"
			? new FBXLoader().parse(buffer, "")
			: new OBJLoader().parse(new TextDecoder().decode(buffer));
	// `OBJLoader.parse` 遇到垃圾输入既不自报错也不抛异常，只返回空 Group；
	// 不自己数网格的话，用户会看到「导入成功但场景里什么都没有」。
	if (meshCountOf(object) === 0) {
		throw new Error("模型文件里没有可显示的网格，请确认文件未损坏且格式正确");
	}
	return normalizeModel(object);
};
