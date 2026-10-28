import { describe, expect, it } from "vitest";

import { createDefaultProject } from "../model/document";
import { buildAssistantScene } from "./assistant-scene";

describe("buildAssistantScene", () => {
	it("按描述补齐多人、机位和室内道具", () => {
		const result = buildAssistantScene(createDefaultProject(), "两个人在办公室面对面交谈");

		expect(result.project.objects.filter((object) => object.kind === "character")).toHaveLength(2);
		expect(result.project.objects.filter((object) => object.kind === "prop")).toHaveLength(1);
		expect(result.project.cameras).toHaveLength(1);
		expect(result.summary).toContain("角色 +1");
	});

	it("重复描述不会清空或重复已有基础场景", () => {
		const project = createDefaultProject();
		const first = buildAssistantScene(project, "一个人在办公室");
		const second = buildAssistantScene(first.project, "一个人在办公室");

		expect(second.project).toBe(first.project);
		expect(second.summary).toContain("已经存在");
	});

	it("识别常见镜头词并微调当前机位", () => {
		const project = createDefaultProject();
		const result = buildAssistantScene(project, "一个人在木屋里做近景特写");
		const camera = result.project.cameras[0]!;

		expect(camera.transform.position[2]).toBeCloseTo(4);
		expect(camera.fov).toBe(42);
		expect(result.summary).toContain("机位推近");
	});
});
