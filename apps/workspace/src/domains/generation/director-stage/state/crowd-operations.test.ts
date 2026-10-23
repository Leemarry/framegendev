import { describe, expect, it } from "vitest";

import {
	createDefaultProject,
	type DirectorCharacterObject,
	type DirectorProject,
} from "../model/document";
import { crowdGridOffsets } from "../model/crowd";
import { addCrowd, crowdsOf, removeCrowd, resizeCrowd } from "./project-operations";

/** 清空对象与阵列的项目，方便数人数。 */
const emptyProject = (): DirectorProject => {
	const base = createDefaultProject();
	return { ...base, objects: [], crowds: [] };
};

const membersOf = (project: DirectorProject, crowdId: string): DirectorCharacterObject[] =>
	project.objects.filter(
		(object): object is DirectorCharacterObject =>
			object.kind === "character" && object.crowdId === crowdId,
	);

const positionsOf = (project: DirectorProject, crowdId: string) =>
	membersOf(project, crowdId).map((object) => object.transform.position);

describe("新增群众阵列", () => {
	it("默认 3x3 生成 9 个角色，共享 crowdId 与标签", () => {
		const project = addCrowd(emptyProject(), { position: [0, 0, 0] });
		const members = membersOf(project, "crowd_1");
		expect(members).toHaveLength(9);
		for (const member of members) {
			expect(member.crowdLabel).toBe("群众（3x3）");
		}
		expect(project.crowds[0]?.id).toBe("crowd_1");
	});

	it("成员位置按锚点 + 网格偏移铺开", () => {
		const project = addCrowd(emptyProject(), {
			rows: 2,
			columns: 2,
			spacing: 2,
			position: [0, 0, 0],
		});
		expect(positionsOf(project, "crowd_1")).toEqual(crowdGridOffsets(2, 2, 2));
	});

	it("行列与间距超限时按限位夹紧", () => {
		const project = addCrowd(emptyProject(), { rows: 99, columns: 0, spacing: 0.001 });
		const crowd = project.crowds[0];
		expect(crowd?.rows).toBe(12);
		expect(crowd?.columns).toBe(1);
		expect(crowd?.spacing).toBe(0.1);
		expect(membersOf(project, "crowd_1")).toHaveLength(12);
	});

	it("第二个阵列的 id 递增，互不干扰", () => {
		const first = addCrowd(emptyProject(), { rows: 2, columns: 2 });
		const second = addCrowd(first, { rows: 1, columns: 2 });
		expect(membersOf(second, "crowd_1")).toHaveLength(4);
		expect(membersOf(second, "crowd_2")).toHaveLength(2);
	});
});

describe("调整群众阵列", () => {
	it("缩小：多出来的人被删掉，留下的人按新网格重排", () => {
		const project = addCrowd(emptyProject(), { rows: 3, columns: 3, position: [0, 0, 0] });
		const before = membersOf(project, "crowd_1").map((member) => member.id);
		const resized = resizeCrowd(project, "crowd_1", { rows: 2, columns: 2 });
		const members = membersOf(resized, "crowd_1");
		expect(members).toHaveLength(4);
		expect(members.map((member) => member.id)).toEqual(before.slice(0, 4));
		expect(positionsOf(resized, "crowd_1")).toEqual(crowdGridOffsets(2, 2, 1.2));
		expect(resized.crowds[0]?.label).toBe("群众（2x2）");
		expect(members.every((member) => member.crowdLabel === "群众（2x2）")).toBe(true);
	});

	it("放大：补足新成员，全部带 crowdId", () => {
		const project = addCrowd(emptyProject(), { rows: 2, columns: 2, position: [0, 0, 0] });
		const resized = resizeCrowd(project, "crowd_1", { rows: 3, columns: 3 });
		const members = membersOf(resized, "crowd_1");
		expect(members).toHaveLength(9);
		expect(members.every((member) => member.crowdId === "crowd_1")).toBe(true);
		expect(positionsOf(resized, "crowd_1")).toEqual(crowdGridOffsets(3, 3, 1.2));
	});

	it("只改间距：人数不变，位置按新间距重排", () => {
		const project = addCrowd(emptyProject(), { rows: 2, columns: 2, position: [0, 0, 0] });
		const resized = resizeCrowd(project, "crowd_1", { spacing: 3 });
		expect(membersOf(resized, "crowd_1")).toHaveLength(4);
		expect(positionsOf(resized, "crowd_1")).toEqual(crowdGridOffsets(2, 2, 3));
	});

	it("改素体同步到全组成员", () => {
		const project = addCrowd(emptyProject(), { rows: 2, columns: 2, bodyType: "child" });
		const resized = resizeCrowd(project, "crowd_1", { bodyType: "chibi" });
		expect(membersOf(resized, "crowd_1").every((member) => member.bodyType === "chibi")).toBe(true);
		expect(resized.crowds[0]?.bodyType).toBe("chibi");
	});

	it("未知阵列原样返回同一引用", () => {
		const project = addCrowd(emptyProject());
		expect(resizeCrowd(project, "crowd_none", { rows: 2 })).toBe(project);
	});

	it("旧数据只有 crowdId、没有记录时也能补记录并重排", () => {
		const legacy = addCrowd(emptyProject(), { rows: 2, columns: 2, position: [0, 0, 0] });
		const withoutRecord: DirectorProject = { ...legacy, crowds: [] };
		const resized = resizeCrowd(withoutRecord, "crowd_1", { rows: 1, columns: 4 });
		expect(membersOf(resized, "crowd_1")).toHaveLength(4);
		expect(resized.crowds[0]?.rows).toBe(1);
		expect(resized.crowds[0]?.columns).toBe(4);
	});
});

describe("删除群众阵列", () => {
	it("成员与记录一起删掉", () => {
		const project = addCrowd(emptyProject(), { rows: 2, columns: 2 });
		const removed = removeCrowd(project, "crowd_1");
		expect(membersOf(removed, "crowd_1")).toHaveLength(0);
		expect(removed.crowds).toHaveLength(0);
	});

	it("清掉指向阵列与成员的轨道", () => {
		const project = addCrowd(emptyProject(), { rows: 1, columns: 2 });
		const memberId = membersOf(project, "crowd_1")[0]?.id ?? "";
		const withTracks: DirectorProject = {
			...project,
			timeline: {
				...project.timeline,
				tracks: [
					{ targetType: "crowd", targetId: "crowd_1", property: "position", keyframes: [] },
					{ targetType: "object", targetId: memberId, property: "position", keyframes: [] },
					{ targetType: "camera", targetId: "cam_1", property: "fov", keyframes: [] },
				],
			},
		};
		const removed = removeCrowd(withTracks, "crowd_1");
		expect(removed.timeline.tracks).toHaveLength(1);
		expect(removed.timeline.tracks[0]?.targetType).toBe("camera");
	});

	it("机位注视成员时回退成手动注视", () => {
		const project = addCrowd(emptyProject(), { rows: 1, columns: 1 });
		const memberId = membersOf(project, "crowd_1")[0]?.id ?? "";
		const withTarget: DirectorProject = {
			...project,
			cameras: project.cameras.map((camera) => ({
				...camera,
				targetMode: "object" as const,
				targetObjectId: memberId,
			})),
		};
		const removed = removeCrowd(withTarget, "crowd_1");
		expect(removed.cameras[0]?.targetMode).toBe("manual");
		expect(removed.cameras[0]?.targetObjectId).toBeUndefined();
	});

	it("未知阵列原样返回同一引用", () => {
		const project = addCrowd(emptyProject());
		expect(removeCrowd(project, "crowd_none")).toBe(project);
	});
});

describe("汇总群众阵列", () => {
	it("返回编排记录与成员", () => {
		const project = addCrowd(emptyProject(), { rows: 2, columns: 3 });
		const crowds = crowdsOf(project);
		expect(crowds).toHaveLength(1);
		expect(crowds[0]?.crowd.rows).toBe(2);
		expect(crowds[0]?.crowd.columns).toBe(3);
		expect(crowds[0]?.members).toHaveLength(6);
	});

	it("旧数据缺少记录时按成员现况补出记录", () => {
		const legacy = addCrowd(emptyProject(), { rows: 2, columns: 2 });
		const withoutRecord: DirectorProject = { ...legacy, crowds: [] };
		const crowds = crowdsOf(withoutRecord);
		expect(crowds[0]?.crowd.id).toBe("crowd_1");
		expect(crowds[0]?.members).toHaveLength(4);
		expect(crowds[0]?.crowd.rows * crowds[0]!.crowd.columns).toBeGreaterThanOrEqual(4);
	});
});
