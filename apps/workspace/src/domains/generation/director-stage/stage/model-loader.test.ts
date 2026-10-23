import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { loadModelFromBuffer, normalizedModelHeight, normalizeModel } from "./model-loader";

/** 一个 2x2x2 的立方体 OBJ，缩放后应当变成高度 1.8 的盒子。 */
const cubeObj = `
v -1 -1 -1
v 1 -1 -1
v 1 1 -1
v -1 1 -1
v -1 -1 1
v 1 -1 1
v 1 1 1
v -1 1 1
f 1 2 3 4
f 5 6 7 8
f 1 2 6 5
f 2 3 7 6
f 3 4 8 7
f 4 1 5 8
`;

const toBuffer = (text: string): ArrayBuffer =>
	new TextEncoder().encode(text).buffer as ArrayBuffer;

const boxOf = (object: THREE.Object3D): THREE.Box3 => new THREE.Box3().setFromObject(object);

describe("模型归一化", () => {
	it("等比缩放到真人高度", () => {
		const object = loadModelFromBuffer("obj", toBuffer(cubeObj));
		const size = new THREE.Vector3();
		boxOf(object).getSize(size);
		expect(Number(size.y.toFixed(4))).toBe(normalizedModelHeight);
	});

	it("底面贴地、水平居中", () => {
		const object = loadModelFromBuffer("obj", toBuffer(cubeObj));
		const box = boxOf(object);
		expect(Number(box.min.y.toFixed(4))).toBe(0);
		expect(Number(((box.min.x + box.max.x) / 2).toFixed(4))).toBe(0);
		expect(Number(((box.min.z + box.max.z) / 2).toFixed(4))).toBe(0);
	});

	it("外壳带释放钩子，几何体可以被释放", () => {
		const object = loadModelFromBuffer("obj", toBuffer(cubeObj));
		expect(typeof object.userData.disposeModel).toBe("function");
		let meshes = 0;
		object.traverse((child) => {
			if (child instanceof THREE.Mesh) meshes += 1;
		});
		expect(meshes).toBeGreaterThan(0);
		(object.userData.disposeModel as () => void)();
	});

	it("高度为 0 的退化物不参与缩放，也不会除零", () => {
		const flat = new THREE.Group();
		flat.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial()));
		const wrapper = normalizeModel(flat);
		expect(Number.isFinite(wrapper.scale.y)).toBe(true);
	});

	it("OBJ 解析失败时抛错而不是给空模型", () => {
		expect(() => loadModelFromBuffer("obj", toBuffer("这不是 OBJ"))).toThrow();
	});
});
