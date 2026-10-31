import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { createDefaultProject } from "../model/document";
import { generateDirectorScenePlan } from "../api/plan";
import { useDirectorSceneAssistant } from "./useDirectorSceneAssistant";

vi.mock("../api/plan", () => ({ generateDirectorScenePlan: vi.fn() }));

describe("useDirectorSceneAssistant", () => {
	it("includes the edited draft in a follow-up request without modifying the project", async () => {
		const draft = {
			characters: [
				{ name: "小明", keyframes: [{ time: 2, position: [2, 0, 0] as [number, number, number] }] },
			],
			props: [],
			cameras: [],
		};
		vi.mocked(generateDirectorScenePlan).mockResolvedValue({ summary: "新计划", plan: draft });
		const project = createDefaultProject();
		const before = JSON.stringify(project);
		const { result } = renderHook(() => useDirectorSceneAssistant({ projectId: "project-1" }));
		await act(async () => {
			await result.current.generate("镜头推近", project, undefined, draft);
		});
		const request = vi.mocked(generateDirectorScenePlan).mock.lastCall?.[1];
		expect(request?.prompt).toContain("镜头推近");
		expect(request?.prompt).toContain(JSON.stringify(draft));
		expect(request?.prompt).toContain("返回修改后的完整计划");
		expect(JSON.stringify(project)).toBe(before);
	});

	it("rejects oversized drafts rather than truncating them", async () => {
		vi.mocked(generateDirectorScenePlan).mockClear();
		const { result } = renderHook(() => useDirectorSceneAssistant({ projectId: "project-1" }));
		const draft = { characters: [{ name: "字".repeat(6000) }], props: [], cameras: [] };
		await expect(
			result.current.generate("镜头推近", createDefaultProject(), undefined, draft),
		).rejects.toThrow("过长");
		expect(generateDirectorScenePlan).not.toHaveBeenCalled();
	});
});
