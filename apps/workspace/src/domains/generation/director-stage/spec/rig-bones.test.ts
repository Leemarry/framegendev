import { describe, expect, it } from "vitest";

import { jointAngleLimit } from "./body-types";
import {
	baselineBoneScales,
	bodyBoneScales,
	bodyRigScale,
	defaultArmPose,
	METERS_TO_INCHES,
	rigBones,
	rigHeight,
	rigOffsets,
	rigRotations,
} from "./rig-bones";

const degrees = (value: number) => Number((value * (180 / Math.PI)).toFixed(6));

describe("骨骼契约", () => {
	it("基线缩放只有腰椎不是 1", () => {
		const notOne = Object.entries(baselineBoneScales).filter(
			([, scale]) => scale[0] !== 1 || scale[1] !== 1 || scale[2] !== 1,
		);
		expect(notOne).toEqual([[rigBones.spine1, [1, 1.02, 1.02]]]);
	});

	it("男性素体也不是空表：骨盆与腰椎略微加宽", () => {
		const scales = bodyBoneScales("mannequin");
		expect(scales[rigBones.pelvis]).toEqual([1, 1.02, 1.02]);
		expect(scales[rigBones.spine1]).toEqual([1, 1.02, 1.02]);
	});

	it("二头身靠放大头部骨骼得到大头", () => {
		expect(bodyBoneScales("chibi")[rigBones.head]).toEqual([4, 4, 4]);
		expect(bodyBoneScales("chibi")[rigBones.neck]).toEqual([0.72, 0.76, 0.76]);
	});

	it("纤细素体收窄骨盆、收细前臂与大腿", () => {
		const scales = bodyBoneScales("slim");
		expect(scales[rigBones.pelvis]).toEqual([0.98, 0.75, 0.9]);
		expect(scales[rigBones.leftForearm]).toEqual([1, 1, 0.78]);
		expect(scales[rigBones.rightThigh]).toEqual([1, 0.84, 0.84]);
	});

	it("整体缩放只有少年、儿童、二头身会变", () => {
		expect(bodyRigScale("mannequin")).toEqual([1, 1, 1]);
		expect(bodyRigScale("female")).toEqual([1, 1, 1]);
		expect(bodyRigScale("teen")).toEqual([0.88, 0.88, 0.88]);
		expect(bodyRigScale("child")).toEqual([0.72, 0.72, 0.72]);
		expect(bodyRigScale("chibi")).toEqual([0.56, 0.56, 0.56]);
	});

	it("身高按体型查表，女性与纤细一档、宽厚与健壮一档", () => {
		expect(rigHeight("female")).toBe(1.98);
		expect(rigHeight("slim")).toBe(1.98);
		expect(rigHeight("broad")).toBe(2.08);
		expect(rigHeight("muscular")).toBe(2.08);
		expect(rigHeight("teen")).toBe(1.78);
		expect(rigHeight("child")).toBe(1.46);
		expect(rigHeight("chibi")).toBe(1.18);
		expect(rigHeight("mannequin")).toBe(2.04);
	});
});

describe("控制表 → 骨骼旋转", () => {
	const limit = jointAngleLimit("mannequin");

	it("躯干是 [yaw, roll, -pitch]", () => {
		const rotations = rigRotations({ "body.yaw": 10, "body.roll": 20, "body.pitch": 30 }, limit);
		expect(rotations[rigBones.pelvis]?.map(degrees)).toEqual([10, 20, -30]);
	});

	it("头部 pitch 不取反（与躯干相反）", () => {
		const rotations = rigRotations({ "head.pitch": 15 }, limit);
		expect(rotations[rigBones.head]?.map(degrees)).toEqual([0, 0, 15]);
	});

	it("肩是 [twist, spread, -pitch]，髋是 [twist, -spread, pitch]", () => {
		const rotations = rigRotations(
			{
				"leftShoulder.twist": 5,
				"rightShoulder.spread": 7,
				"leftHip.spread": 9,
				"rightHip.pitch": 11,
			},
			limit,
		);
		expect(rotations[rigBones.leftUpperArm]?.map(degrees)).toEqual([5, 0, 0]);
		expect(rotations[rigBones.rightUpperArm]?.map(degrees)).toEqual([0, 7, 0]);
		expect(rotations[rigBones.leftThigh]?.map(degrees)).toEqual([0, -9, 0]);
		expect(rotations[rigBones.rightThigh]?.map(degrees)).toEqual([0, 0, 11]);
	});

	it("肘与膝只能屈，落在 Z 轴且取负", () => {
		const rotations = rigRotations({ "leftElbow.bend": 40, "rightKnee.bend": 50 }, limit);
		expect(rotations[rigBones.leftForearm]?.map(degrees)).toEqual([0, 0, -40]);
		expect(rotations[rigBones.rightCalf]?.map(degrees)).toEqual([0, 0, -50]);
	});

	it("手与脚是 [twist, roll, pitch]", () => {
		const rotations = rigRotations(
			{ "leftHand.twist": 3, "leftFoot.roll": 4, "rightFoot.pitch": 6 },
			limit,
		);
		expect(rotations[rigBones.leftHand]?.map(degrees)).toEqual([3, 0, 0]);
		expect(rotations[rigBones.leftFoot]?.map(degrees)).toEqual([0, 4, 0]);
		expect(rotations[rigBones.rightFoot]?.map(degrees)).toEqual([0, 0, 6]);
	});

	it("角度按体型上限夹紧", () => {
		const chibi = rigRotations({ "body.pitch": 89 }, jointAngleLimit("chibi"));
		expect(chibi[rigBones.pelvis]?.map(degrees)).toEqual([0, 0, -58]);
		const child = rigRotations({ "body.pitch": 89 }, jointAngleLimit("child"));
		expect(child[rigBones.pelvis]?.map(degrees)).toEqual([0, 0, -72]);
	});

	it("未知通道一律当成 0，不猜关节", () => {
		const rotations = rigRotations({ 已经下线的通道: 45 }, limit);
		for (const value of Object.values(rotations)) {
			expect(value).toEqual([0, 0, 0]);
		}
	});
});

describe("控制表 → 骨骼位移", () => {
	it("没有升降时不返回任何位移", () => {
		expect(rigOffsets({})).toEqual({});
		expect(rigOffsets({ "body.offsetY": 0 })).toEqual({});
	});

	it("升降落在骨盆的 Z 轴，并按米→英寸换算", () => {
		const offsets = rigOffsets({ "body.offsetY": 0.5 });
		expect(offsets[rigBones.pelvis]?.[0]).toBe(0);
		expect(offsets[rigBones.pelvis]?.[2]).toBeCloseTo(0.5 * METERS_TO_INCHES, 6);
	});
});

describe("默认手臂姿势", () => {
	it("上臂外张 25°、前臂内收 25°", () => {
		expect(defaultArmPose[rigBones.leftUpperArm]?.map(degrees)).toEqual([0, 25, 0]);
		expect(defaultArmPose[rigBones.rightUpperArm]?.map(degrees)).toEqual([0, -25, 0]);
		expect(defaultArmPose[rigBones.leftForearm]?.map(degrees)).toEqual([0, 0, 25]);
		expect(defaultArmPose[rigBones.rightForearm]?.map(degrees)).toEqual([0, 0, 25]);
	});
});
