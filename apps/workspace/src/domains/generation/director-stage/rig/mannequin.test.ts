import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { bodyTypeOf, bodyTypes, baseProportions } from "../spec/body-types";
import { posePresetOf } from "../spec/poses";
import { createMannequin } from "./mannequin";
import { jointNames, jointParents } from "./skeleton";

const DEG = Math.PI / 180;

const meshesOf = (root: THREE.Object3D): THREE.Mesh[] => {
	const meshes: THREE.Mesh[] = [];
	root.traverse((object) => {
		if (object instanceof THREE.Mesh) meshes.push(object);
	});
	return meshes;
};

describe("人偶网格", () => {
	it("8 种素体都能建出人偶，关节齐全且层级正确", () => {
		for (const bodyType of bodyTypes) {
			const mannequin = createMannequin({ bodyType: bodyType.id, color: "#4F8EF7" });
			for (const name of jointNames) {
				expect(mannequin.joints[name], `${bodyType.id} 缺少关节 ${name}`).toBeDefined();
				const parent = jointParents[name];
				if (!parent) continue;
				expect(mannequin.joints[name]?.parent?.name, `${bodyType.id} 的 ${name} 挂错了父级`).toBe(
					parent,
				);
			}
			mannequin.dispose();
		}
	});

	it("站立时根组高度等于髋高，蹲下时被压低", () => {
		const mannequin = createMannequin({ bodyType: "mannequin", color: "#4F8EF7" });
		expect(mannequin.root.position.y).toBeCloseTo(baseProportions.hipY, 6);
		mannequin.applyPose({ "body.offsetY": -0.43 });
		expect(mannequin.root.position.y).toBeCloseTo(baseProportions.hipY - 0.43, 6);
		mannequin.dispose();
	});

	it("姿势直接落到关节旋转上（T 型外展）", () => {
		const mannequin = createMannequin({ bodyType: "mannequin", color: "#4F8EF7" });
		const tPose = posePresetOf("t-pose");
		expect(tPose).toBeDefined();
		mannequin.applyPose(tPose?.controls ?? {});
		expect(mannequin.joints.leftShoulder.rotation.z).toBeCloseTo(70 * DEG, 6);
		expect(mannequin.joints.rightShoulder.rotation.z).toBeCloseTo(-70 * DEG, 6);
		expect(mannequin.joints.leftShoulder.rotation.order).toBe("XYZ");
		mannequin.dispose();
	});

	it("每个预设都能应用且不产生 NaN", () => {
		const mannequin = createMannequin({ bodyType: "child", color: "#4F8EF7" });
		for (const preset of ["crouch", "kneel-one", "fight", "phone", "cross-arms"] as const) {
			mannequin.applyPose(posePresetOf(preset)?.controls ?? {});
			for (const name of jointNames) {
				const { x, y, z } = mannequin.joints[name].rotation;
				expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
			}
		}
		mannequin.dispose();
	});

	it("小孩子比成年人矮", () => {
		const child = createMannequin({ bodyType: "child", color: "#4F8EF7" });
		const adult = createMannequin({ bodyType: "mannequin", color: "#4F8EF7" });
		expect(child.root.position.y).toBeLessThan(adult.root.position.y);
		child.dispose();
		adult.dispose();
	});

	it("建出了实体网格（不只是空关节）", () => {
		const mannequin = createMannequin({ bodyType: "mannequin", color: "#4F8EF7" });
		const meshes = meshesOf(mannequin.root);
		// 骨盆 1 + 躯干(腰/腰缝/胸/胸缝/肩球2) 6 + 颈 1 + 头(头/面部/眼2/鼻/嘴) 6
		// + 髋球 2 + 每侧(上臂/肘球/前臂/腕球/手掌/拇指/四指/大腿/膝球/小腿/踝球/脚/脚趾) 13×2
		expect(meshes.length).toBe(42);
		for (const mesh of meshes) {
			expect(mesh.castShadow).toBe(true);
			expect(mesh.receiveShadow).toBe(true);
		}
		mannequin.dispose();
	});

	it("换色只改材质，不重建网格", () => {
		const mannequin = createMannequin({ bodyType: "mannequin", color: "#4F8EF7" });
		const target = meshesOf(mannequin.root)[0];
		expect(target).toBeDefined();
		mannequin.setColor("#E0524D");
		const material = target?.material as THREE.MeshStandardMaterial;
		expect(material.color.getHexString()).toBe("e0524d");
		expect(meshesOf(mannequin.root)[0]).toBe(target);
		mannequin.dispose();
	});

	it("可见性开关只影响根组", () => {
		const mannequin = createMannequin({ bodyType: "mannequin", color: "#4F8EF7" });
		mannequin.setVisible(false);
		expect(mannequin.root.visible).toBe(false);
		mannequin.setVisible(true);
		expect(mannequin.root.visible).toBe(true);
		mannequin.dispose();
	});

	it("释放后不抛错", () => {
		const mannequin = createMannequin({ bodyType: "chibi", color: "#4F8EF7" });
		expect(() => mannequin.dispose()).not.toThrow();
	});

	it("未知素体回落到男性素体仍可渲染", () => {
		const mannequin = createMannequin({
			bodyType: bodyTypeOf("does-not-exist").id,
			color: "#4F8EF7",
		});
		expect(meshesOf(mannequin.root).length).toBeGreaterThan(0);
		mannequin.dispose();
	});
});
