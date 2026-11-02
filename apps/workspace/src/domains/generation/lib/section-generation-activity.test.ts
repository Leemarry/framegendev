import { describe, expect, it } from "vitest";
import type { GenerationTask } from "@/domains/generation/api/generation";
import {
	generationActivityRailState,
	sectionGenerationActivityKey,
	sectionGenerationActivityMap,
	sectionGenerationActivityOf,
} from "@/domains/generation/lib/section-generation-activity";
import { pendingResourceGenerationStatus } from "@/domains/generation/lib/resource-generation-status";

const makeTask = (overrides: Partial<GenerationTask> = {}): GenerationTask => ({
	id: "task-1",
	kind: "image",
	routeId: "route",
	familyId: "family",
	versionId: "version",
	provider: "provider",
	modelId: "model-id",
	model: "model",
	prompt: "prompt",
	referenceUrls: [],
	referenceAssetIds: [],
	params: {},
	status: "running",
	message: "",
	assets: [],
	usage: {
		inputTokens: 0,
		outputTokens: 0,
		totalTokens: 0,
		reasoningTokens: 0,
		cachedTokens: 0,
	},
	createdAt: "2026-01-01T00:00:00.000Z",
	updatedAt: "2026-01-01T00:00:00.000Z",
	retryCount: 0,
	...overrides,
});

const resource = {
	blockId: "section_character",
	documentId: "story-doc",
	id: "res-xiaque",
	sectionId: "section_character",
};

describe("sectionGenerationActivityMap", () => {
	it("按 documentId + blockId 找到外面发起的生成任务", () => {
		const activity = sectionGenerationActivityMap({
			optimisticStatuses: {},
			resources: [resource],
			tasks: [makeTask({ documentId: "story-doc", sectionId: "section_character" })],
		});
		expect(sectionGenerationActivityOf(activity, "story-doc", "section_character")?.kind).toBe(
			"pending",
		);
	});

	it("任务用 sectionId、资源用 blockId 时也能对上", () => {
		const activity = sectionGenerationActivityMap({
			optimisticStatuses: {},
			resources: [{ ...resource, blockId: "block-1", sectionId: "legacy-section" }],
			tasks: [makeTask({ documentId: "story-doc", sectionId: "legacy-section" })],
		});
		expect(sectionGenerationActivityOf(activity, "story-doc", "block-1")?.kind).toBe("pending");
	});

	it("批量还没提交出任务时，乐观占位也算生成中", () => {
		const activity = sectionGenerationActivityMap({
			optimisticStatuses: {
				"res-xiaque": pendingResourceGenerationStatus({
					message: "正在优化提示词",
					taskId: "batch:batch-1:item-1",
				}),
			},
			resources: [resource],
			tasks: [],
		});
		const status = sectionGenerationActivityOf(activity, "story-doc", "section_character");
		expect(status?.kind).toBe("pending");
		expect(status?.message).toBe("正在优化提示词");
	});

	it("服务端任务比乐观占位更新时以任务为准", () => {
		const activity = sectionGenerationActivityMap({
			optimisticStatuses: {
				"res-xiaque": pendingResourceGenerationStatus({
					taskId: "batch:batch-1:item-1",
					updatedAt: "2026-01-01T00:00:00.000Z",
				}),
			},
			resources: [resource],
			tasks: [
				makeTask({
					documentId: "story-doc",
					sectionId: "section_character",
					status: "completed",
					updatedAt: "2026-01-01T00:05:00.000Z",
				}),
			],
		});
		expect(sectionGenerationActivityOf(activity, "story-doc", "section_character")?.kind).toBe(
			"completed",
		);
	});

	it("乐观占位比服务端旧状态新时以占位为准", () => {
		const activity = sectionGenerationActivityMap({
			optimisticStatuses: {
				"res-xiaque": pendingResourceGenerationStatus({
					taskId: "batch:batch-1:item-1",
					updatedAt: "2026-01-01T00:10:00.000Z",
				}),
			},
			resources: [resource],
			tasks: [
				makeTask({
					documentId: "story-doc",
					sectionId: "section_character",
					status: "failed",
					updatedAt: "2026-01-01T00:05:00.000Z",
				}),
			],
		});
		expect(sectionGenerationActivityOf(activity, "story-doc", "section_character")?.kind).toBe(
			"pending",
		);
	});
});

describe("generationActivityRailState", () => {
	it("把活动状态收敛成侧栏需要显示的三态", () => {
		expect(generationActivityRailState(pendingResourceGenerationStatus({ taskId: "t" }))).toBe(
			"generating",
		);
		expect(
			generationActivityRailState({
				kind: "failed",
				label: "生成失败",
				status: "failed",
				taskId: "t",
			}),
		).toBe("failed");
		expect(
			generationActivityRailState({
				kind: "canceled",
				label: "已取消",
				status: "canceled",
				taskId: "t",
			}),
		).toBe("canceled");
		expect(
			generationActivityRailState({
				kind: "completed",
				label: "已完成",
				status: "completed",
				taskId: "t",
			}),
		).toBeUndefined();
	});
});

describe("sectionGenerationActivityKey", () => {
	it("与 section 身份 key 使用同一套编码", () => {
		expect(sectionGenerationActivityKey("story-doc", "block 1")).toBe("story-doc:block%201");
	});
});
