import { describe, expect, it } from "vitest";

import { baseProportions, bodyTypeOf } from "../spec/body-types";
import { posePresets } from "../spec/poses";
import {
	bodyOffsetChannel,
	bodyOffsetY,
	evaluateJoints,
	isJointChannel,
	isPoseChannel,
	jointNames,
	jointParents,
	restJointOffsets,
	rigAnchors,
} from "./skeleton";

describe("骨架静止挂点", () => {
	const offsets = restJointOffsets(baseProportions);
	const anchors = rigAnchors(baseProportions);

	it("根关节在髋高", () => {
		expect(offsets.root).toEqual([0, baseProportions.hipY, 0]);
	});

	it("躯干组以髋为原点，颈、肩按上游锚点向上堆叠", () => {
		// 躯干不带位置：躯干旋转绕髋部转（与上游装配函数一致）。
		expect(offsets.torso).toEqual([0, 0, 0]);
		expect(offsets.neck[1]).toBeCloseTo(anchors.neckY - anchors.hipY, 6);
		// 横向用整条肩宽，不是一半；左侧 +X。
		expect(offsets.leftShoulder[0]).toBeCloseTo(baseProportions.shoulderWidth, 6);
		expect(offsets.rightShoulder[0]).toBeCloseTo(-baseProportions.shoulderWidth, 6);
		expect(offsets.leftShoulder[1]).toBeCloseTo(anchors.armRootY - anchors.hipY, 6);
	});

	it("手臂与腿按「长度 + 半径」向下延伸，关节球留出位置", () => {
		expect(offsets.leftElbow[1]).toBeCloseTo(
			-(
				baseProportions.upperArmLength +
				baseProportions.upperArmRadius +
				baseProportions.elbowRadius
			),
			6,
		);
		expect(offsets.leftWrist[1]).toBeCloseTo(
			-(
				baseProportions.forearmLength +
				baseProportions.forearmRadius +
				baseProportions.wristRadius
			),
			6,
		);
		expect(offsets.leftKnee[1]).toBeCloseTo(
			-(baseProportions.thighLength + baseProportions.thighRadius + baseProportions.kneeRadius),
			6,
		);
		expect(offsets.leftAnkle[1]).toBeCloseTo(
			-(baseProportions.calfLength + baseProportions.calfRadius + baseProportions.ankleRadius),
			6,
		);
		expect(offsets.leftHip[0]).toBeCloseTo(baseProportions.legSpread, 6);
		// 腿根略低于髋高，骨盆球不会和腿根打架。
		expect(offsets.leftHip[1]).toBeCloseTo(-baseProportions.pelvisRadius * 0.35, 6);
	});

	it("二头身的挂点比成年素体矮", () => {
		const chibi = restJointOffsets(bodyTypeOf("chibi").proportions);
		const adult = restJointOffsets(bodyTypeOf("mannequin").proportions);
		expect(chibi.root[1]).toBeLessThan(adult.root[1] as number);
	});
});

describe("关节层级", () => {
	it("每个关节都有父级定义，只有根无父级", () => {
		for (const name of jointNames) {
			const parent = jointParents[name];
			if (name === "root") expect(parent).toBeNull();
			else expect(parent, `${name} 缺少父关节`).not.toBeNull();
		}
	});

	it("父关节必须在自己之前出现，保证按顺序构建", () => {
		for (const name of jointNames) {
			const parent = jointParents[name];
			if (!parent) continue;
			expect(jointNames.indexOf(parent)).toBeLessThan(jointNames.indexOf(name));
		}
	});
});

describe("姿势求值", () => {
	it("站立时所有关节归零", () => {
		const rotations = evaluateJoints({}, "mannequin");
		for (const name of jointNames) {
			expect(rotations[name]).toEqual([0, 0, 0]);
		}
	});

	it("T 型把双臂外展到水平，左右符号相反", () => {
		const rotations = evaluateJoints(
			{
				"leftShoulder.spread": -70,
				"rightShoulder.spread": 70,
				"leftShoulder.pitch": 15,
				"rightShoulder.pitch": 15,
			},
			"mannequin",
		);
		expect(rotations.leftShoulder[2]).toBe(70);
		expect(rotations.rightShoulder[2]).toBe(-70);
		expect(rotations.leftShoulder[0]).toBe(-15);
	});

	it("蹲下把整体压低并把髋膝折起来", () => {
		const controls = { "body.offsetY": -0.43, "leftHip.pitch": 92, "leftKnee.bend": 112 };
		expect(bodyOffsetY(controls)).toBe(-0.43);
		const rotations = evaluateJoints(controls, "mannequin");
		expect(rotations.leftHip[0]).toBe(-90);
		expect(rotations.leftKnee[0]).toBe(90);
	});

	it("角度按体型夹紧", () => {
		const rotations = evaluateJoints({ "leftKnee.bend": 112 }, "chibi");
		expect(rotations.leftKnee[0]).toBe(58);
		const child = evaluateJoints({ "leftKnee.bend": 112 }, "child");
		expect(child.leftKnee[0]).toBe(72);
	});

	it("位移通道不参与角度夹紧", () => {
		const rotations = evaluateJoints({ "body.offsetY": -5 }, "chibi");
		expect(rotations.root).toEqual([0, 0, 0]);
	});

	it("未知通道被忽略，不会污染关节", () => {
		const rotations = evaluateJoints({ "leftTail.spin": 40, "body.pitch": 10 }, "mannequin");
		expect(rotations.root).toEqual([10, 0, 0]);
		expect(rotations.leftHip).toEqual([0, 0, 0]);
	});

	it("非有限值不会把角色变成 NaN", () => {
		const rotations = evaluateJoints({ "head.pitch": Number.NaN }, "mannequin");
		expect(rotations.neck).toEqual([0, 0, 0]);
		expect(bodyOffsetY({ [bodyOffsetChannel]: Number.NaN })).toBe(0);
	});

	it("每个预设的每个通道都是骨架实现的姿势通道", () => {
		for (const preset of posePresets) {
			for (const channel of Object.keys(preset.controls)) {
				expect(isPoseChannel(channel), `${preset.id} 的 ${channel} 未被骨架实现`).toBe(true);
			}
		}
	});
});

describe("通道校验", () => {
	it("接受骨架通道", () => {
		for (const channel of [
			"body.pitch",
			"torso.yaw",
			"head.roll",
			"leftShoulder.spread",
			"rightElbow.bend",
			"leftHip.twist",
			"rightKnee.bend",
			"leftFoot.pitch",
			"rightHand.twist",
		]) {
			expect(isJointChannel(channel), channel).toBe(true);
		}
	});

	it("拒绝未知通道", () => {
		for (const channel of ["body.offsetY", "leftTail.spin", "shoulder.pitch", "leftShoulder"]) {
			expect(isJointChannel(channel), channel).toBe(false);
		}
	});
});
