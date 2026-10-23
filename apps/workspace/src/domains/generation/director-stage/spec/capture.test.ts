import { describe, expect, it } from "vitest";

import {
	cameraAzimuth,
	captureAzimuths,
	captureCount,
	capturePoses,
	capturePresets,
	captureShotName,
	orbitCameraPose,
} from "./capture";

const near = (actual: number, expected: number, digits = 6) => {
	expect(Number(actual.toFixed(digits))).toBe(Number(expected.toFixed(digits)));
};

describe("截图预设", () => {
	it("三档预设与张数固定", () => {
		expect(capturePresets.map((item) => item.id)).toEqual(["current", "four", "twelve"]);
		expect(captureCount("current")).toBe(1);
		expect(captureCount("four")).toBe(4);
		expect(captureCount("twelve")).toBe(12);
	});

	it("当前视角只有当前朝向", () => {
		expect(captureAzimuths("current", 37)).toEqual([37]);
	});

	it("四方位从当前朝向起每 90° 一张", () => {
		expect(captureAzimuths("four", 0)).toEqual([0, 90, 180, 270]);
		expect(captureAzimuths("four", 10)).toEqual([10, 100, 190, 280]);
	});

	it("十二方位每 30° 一张", () => {
		const azimuths = captureAzimuths("twelve", 0);
		expect(azimuths).toHaveLength(12);
		expect(azimuths[1]).toBe(30);
		expect(azimuths[11]).toBe(330);
	});
});

describe("机位方位计算", () => {
	it("正前方的方位角为 0，右侧为 90", () => {
		near(cameraAzimuth([0, 1.55, 5], [0, 1.05, 0]), 0);
		near(cameraAzimuth([5, 1.55, 0], [0, 1.05, 0]), 90);
		near(cameraAzimuth([0, 1.55, -5], [0, 1.05, 0]), 180);
	});

	it("环绕保持距离与高度", () => {
		const target: [number, number, number] = [0, 1.05, 0];
		const start: [number, number, number] = [0, 1.55, 5];
		const orbit = orbitCameraPose(start, target, 90);
		near(orbit[0], 5);
		near(orbit[1], 1.55);
		near(orbit[2], 0);
		near(Math.hypot(orbit[0] - target[0], orbit[2] - target[2]), 5);
	});

	it("相机在注视点正上方时原样返回，不做除零", () => {
		expect(orbitCameraPose([0, 3, 0], [0, 0, 0], 90)).toEqual([0, 3, 0]);
	});

	it("当前视角的位姿就是原位姿", () => {
		const poses = capturePoses([1, 2, 3], [0, 1, 0], "current");
		expect(poses).toHaveLength(1);
		expect(poses[0]?.position).toEqual([1, 2, 3]);
		expect(poses[0]?.target).toEqual([0, 1, 0]);
	});

	it("四方位位姿绕注视点分布且注视点不变", () => {
		const poses = capturePoses([0, 1.55, 5], [0, 1.05, 0], "four");
		expect(poses).toHaveLength(4);
		expect(poses.every((pose) => pose.target[2] === 0)).toBe(true);
		// 相邻两张转过 90°：第一张在原位，第二张转到侧面
		near(poses[0]!.position[0], 0);
		near(poses[0]!.position[2], 5);
		near(poses[1]!.position[0], 5);
		near(poses[1]!.position[2], 0);
	});
});

describe("截图命名", () => {
	it("与上游一致：名字-截图两位序号", () => {
		expect(captureShotName("角色1", 0)).toBe("角色1-截图01");
		expect(captureShotName("机位2", 9)).toBe("机位2-截图10");
	});
});
