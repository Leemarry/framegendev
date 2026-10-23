import { describe, expect, it } from "vitest";

import {
	crowdDefaults,
	crowdGridOffsets,
	crowdLabel,
	crowdMemberPositions,
	createCrowdRecord,
	normalizeCrowdSize,
} from "./crowd";

describe("群众阵列网格", () => {
	it("3x3 间距 1.2 得到 9 个以原点为中心的位置", () => {
		const offsets = crowdGridOffsets(3, 3, 1.2);
		expect(offsets).toHaveLength(9);
		expect(offsets[0]).toEqual([-1.2, 0, -1.2]);
		expect(offsets[4]).toEqual([0, 0, 0]);
		expect(offsets[8]).toEqual([1.2, 0, 1.2]);
	});

	it("行优先排列：前三个同排、X 递增", () => {
		const offsets = crowdGridOffsets(2, 3, 2);
		// 第一排：z 相同，x 从 -2 走到 2
		expect(offsets.slice(0, 3).map((offset) => offset[2])).toEqual([-1, -1, -1]);
		expect(offsets.slice(0, 3).map((offset) => offset[0])).toEqual([-2, 0, 2]);
		// 第二排整体后移一格
		expect(offsets.slice(3).map((offset) => offset[2])).toEqual([1, 1, 1]);
	});

	it("单人也居中在原点", () => {
		expect(crowdGridOffsets(1, 1, 1.2)).toEqual([[0, 0, 0]]);
	});

	it("坐标归一成 4 位小数且不出现负零", () => {
		const offsets = crowdGridOffsets(4, 4, 0.1);
		for (const offset of offsets) {
			for (const axis of offset) {
				expect(Object.is(axis, -0)).toBe(false);
				expect(Number(axis.toFixed(4))).toBe(axis);
			}
		}
	});

	it("行列与间距被夹到合法范围", () => {
		expect(normalizeCrowdSize(0, 0, 0)).toEqual({ rows: 1, columns: 1, spacing: 0.1 });
		expect(normalizeCrowdSize(2.4, 3.6, 1)).toEqual({ rows: 2, columns: 4, spacing: 1 });
		// 上限同样夹紧：否则一份脏数据能乘出成千上万个角色
		expect(normalizeCrowdSize(99, 99, 99)).toEqual({ rows: 12, columns: 12, spacing: 10 });
		expect(normalizeCrowdSize(Number.NaN, Number.NaN, Number.NaN)).toEqual({
			rows: 1,
			columns: 1,
			spacing: 1,
		});
	});

	it("标签与上游一致", () => {
		expect(crowdLabel(3, 3)).toBe("群众（3x3）");
		expect(crowdLabel(2, 5)).toBe("群众（2x5）");
	});

	it("成员位置 = 锚点 + 偏移", () => {
		const crowd = createCrowdRecord("crowd_1", {
			rows: 2,
			columns: 2,
			spacing: 2,
			position: [0, 0, 4],
		});
		expect(crowdMemberPositions(crowd)).toEqual([
			[-1, 0, 3],
			[1, 0, 3],
			[-1, 0, 5],
			[1, 0, 5],
		]);
	});

	it("默认记录：3x3、间距 1.2、标签带规模", () => {
		const crowd = createCrowdRecord("crowd_7");
		expect(crowd.rows).toBe(crowdDefaults.rows);
		expect(crowd.columns).toBe(crowdDefaults.columns);
		expect(crowd.spacing).toBe(crowdDefaults.spacing);
		expect(crowd.label).toBe("群众（3x3）");
		expect(crowd.position).toEqual([...crowdDefaults.position]);
	});
});
