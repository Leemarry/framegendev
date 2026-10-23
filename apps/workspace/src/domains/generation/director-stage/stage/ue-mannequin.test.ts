import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { METERS_TO_INCHES, rigBones, defaultArmPose } from "../spec/rig-bones";
import { alignToGround, applyRigPose, createUeMannequin, snapshotRig } from "./ue-mannequin";

/** 造一棵只有几根骨骼的假骨架，够验证装配逻辑即可。 */
const fakeRig = () => {
	const root = new THREE.Group();
	const pelvis = new THREE.Bone();
	pelvis.name = rigBones.pelvis;
	pelvis.position.set(0, 1, 0);
	pelvis.scale.set(1, 1, 1);
	root.add(pelvis);

	const spine = new THREE.Bone();
	spine.name = rigBones.spine1;
	spine.position.set(0, 0.2, 0);
	pelvis.add(spine);

	const upperArm = new THREE.Bone();
	upperArm.name = rigBones.leftUpperArm;
	upperArm.position.set(-0.3, 0.3, 0);
	spine.add(upperArm);

	const forearm = new THREE.Bone();
	forearm.name = rigBones.leftForearm;
	forearm.position.set(0, -0.3, 0);
	upperArm.add(forearm);

	const head = new THREE.Bone();
	head.name = rigBones.head;
	head.position.set(0, 0.4, 0);
	spine.add(head);

	return { root, pelvis, spine, upperArm, forearm, head };
};

const degrees = (value: number) => Number((value * (180 / Math.PI)).toFixed(6));

describe("骨骼快照与套姿势", () => {
	it("快照记住每根骨骼的静止姿势", () => {
		const { root, pelvis, head } = fakeRig();
		const rest = snapshotRig(root);
		expect(rest.size).toBe(5);
		expect(rest.get(rigBones.pelvis)?.position).toEqual([0, 1, 0]);
		expect(rest.get(rigBones.head)?.position).toEqual([0, 0.4, 0]);
		expect(pelvis.quaternion.w).toBe(1);
		expect(head.quaternion.w).toBe(1);
	});

	it("空控制表时手臂带默认微曲，躯干保持静止", () => {
		const { root, pelvis, upperArm } = fakeRig();
		const rest = snapshotRig(root);
		applyRigPose(root, { bodyType: "mannequin", controls: {}, rest });
		// 骨盆没有旋转。
		expect(pelvis.quaternion.w).toBeCloseTo(1, 6);
		// 上臂叠了上游 sU() 的 25°（`defaultArmPose` 存的是弧度）。
		const euler = new THREE.Euler().setFromQuaternion(upperArm.quaternion, "XYZ");
		expect(degrees(euler.y)).toBeCloseTo(25, 1);
		expect(defaultArmPose[rigBones.leftUpperArm]?.[1]).toBeCloseTo(25 * (Math.PI / 180), 6);
	});

	it("重复套同一张控制表不会累积（每次都从快照复位）", () => {
		const { root, upperArm, head } = fakeRig();
		const rest = snapshotRig(root);
		const controls = { "body.pitch": 20, "leftShoulder.pitch": 15, "head.yaw": 10 };
		applyRigPose(root, { bodyType: "mannequin", controls, rest });
		const first = { arm: upperArm.quaternion.clone(), head: head.quaternion.clone() };
		for (let round = 0; round < 5; round += 1) {
			applyRigPose(root, { bodyType: "mannequin", controls, rest });
		}
		expect(upperArm.quaternion.angleTo(first.arm)).toBeCloseTo(0, 6);
		expect(head.quaternion.angleTo(first.head)).toBeCloseTo(0, 6);
	});

	it("升降落在骨盆的 Z 轴，并按米→英寸换算", () => {
		const { root, pelvis } = fakeRig();
		const rest = snapshotRig(root);
		applyRigPose(root, { bodyType: "mannequin", controls: { "body.offsetY": 0.25 }, rest });
		expect(pelvis.position.x).toBeCloseTo(0, 6);
		expect(pelvis.position.y).toBeCloseTo(1, 6);
		expect(pelvis.position.z).toBeCloseTo(0.25 * METERS_TO_INCHES, 5);
	});

	it("体型缩放乘在静止缩放上，二头身的头放大 4 倍", () => {
		const { root, head } = fakeRig();
		const rest = snapshotRig(root);
		applyRigPose(root, { bodyType: "chibi", controls: {}, rest });
		expect(head.scale.x).toBeCloseTo(4, 6);
		expect(head.scale.y).toBeCloseTo(4, 6);
		expect(head.scale.z).toBeCloseTo(4, 6);
	});

	it("姿势角度按体型上限夹紧（二头身 58°）", () => {
		const { root, pelvis } = fakeRig();
		const rest = snapshotRig(root);
		applyRigPose(root, { bodyType: "chibi", controls: { "body.pitch": 89 }, rest });
		const euler = new THREE.Euler().setFromQuaternion(pelvis.quaternion, "XYZ");
		expect(degrees(euler.z)).toBeCloseTo(-58, 0);
	});

	it("未知骨骼不被关心，未知通道也不炸", () => {
		const root = new THREE.Group();
		const stranger = new THREE.Bone();
		stranger.name = "Bip001_Not_In_Table";
		root.add(stranger);
		const rest = snapshotRig(root);
		expect(() =>
			applyRigPose(root, { bodyType: "mannequin", controls: { 下线通道: 30 }, rest }),
		).not.toThrow();
		expect(stranger.quaternion.w).toBe(1);
	});
});

describe("贴地对齐", () => {
	it("把脚底压到地面并返回头顶高度", () => {
		const root = new THREE.Group();
		const box = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1));
		box.position.set(0, 5, 0);
		root.add(box);
		const height = alignToGround(root);
		const bounds = new THREE.Box3().setFromObject(root);
		expect(bounds.min.y).toBeCloseTo(0, 5);
		expect(height).toBeCloseTo(2, 5);
	});
});

describe("模型不可用时的降级", () => {
	it("node 环境没有页面 origin，直接判定为没有模型", async () => {
		// 不抛 Invalid URL，而是安静地返回 null，让调用方走胶囊后备。
		await expect(
			createUeMannequin({ bodyType: "mannequin", color: "#4F8EF7" }),
		).resolves.toBeNull();
	});
});
