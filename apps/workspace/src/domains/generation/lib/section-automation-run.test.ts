import { describe, expect, it } from "vitest";
import type { GenerationTask } from "@/domains/generation/api/generation";
import { sectionAutomationRun, sectionAutomationStageFromTask } from "./section-automation-run";

const task = (overrides: Partial<GenerationTask>): GenerationTask =>
	({
		assets: [],
		createdAt: "2026-10-21T00:00:00.000Z",
		documentId: "doc-props",
		familyId: "family",
		id: "task-1",
		kind: "image",
		model: "model",
		modelId: "model-id",
		params: {},
		prompt: "prompt",
		projectId: "project-1",
		provider: "provider",
		referenceAssetIds: [],
		referenceUrls: [],
		retryCount: 0,
		routeId: "route",
		sectionId: "section-1",
		status: "completed",
		updatedAt: "2026-10-21T00:01:00.000Z",
		usage: { cachedTokens: 0, inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 },
		versionId: "version",
		...overrides,
	}) as GenerationTask;

const imageAsset = (slotIndex: number, url = `https://example.com/${slotIndex}.png`) => ({
	kind: "image" as const,
	slotIndex,
	url,
});

describe("sectionAutomationStageFromTask", () => {
	it("maps missing tasks to not_started", () => {
		expect(sectionAutomationStageFromTask(undefined)).toBe("not_started");
	});

	it.each([
		["queued", "queued"],
		["pending", "queued"],
		["submitted", "queued"],
		["running", "generating"],
		["processing", "generating"],
		["completed", "succeeded"],
		["failed", "failed"],
		["cancelled", "failed"],
	])("maps %s to %s", (status, stage) => {
		expect(sectionAutomationStageFromTask(task({ status }))).toBe(stage);
	});
});

describe("sectionAutomationRun", () => {
	it("counts each section stage once, using the latest task per section", () => {
		const run = sectionAutomationRun({
			documentId: "doc-props",
			projectId: "project-1",
			sectionIds: ["section-1", "section-2", "section-3"],
			tasks: [
				task({ id: "t1", sectionId: "section-1", status: "failed" }),
				task({
					createdAt: "2026-10-21T00:05:00.000Z",
					id: "t2",
					sectionId: "section-1",
					status: "running",
					updatedAt: "2026-10-21T00:06:00.000Z",
				}),
				task({ id: "t3", sectionId: "section-2", status: "completed" }),
			],
		});
		expect(run.total).toBe(3);
		expect(run.counts).toEqual({
			failed: 0,
			generating: 1,
			not_started: 1,
			queued: 0,
			succeeded: 1,
		});
		expect(run.settled).toBe(1);
		expect(run.progress).toBeCloseTo(1 / 3, 5);
		expect(run.items[0]).toMatchObject({
			sectionId: "section-1",
			stage: "generating",
			taskId: "t2",
		});
	});

	it("keeps a running task ahead of an older failure for the same section", () => {
		const run = sectionAutomationRun({
			documentId: "doc-props",
			projectId: "project-1",
			sectionIds: ["section-1"],
			tasks: [
				task({ id: "old-failure", status: "failed", updatedAt: "2026-10-21T00:10:00.000Z" }),
				task({
					id: "new-running",
					status: "running",
					updatedAt: "2026-10-21T00:09:00.000Z",
				}),
			],
		});
		expect(run.items[0]?.stage).toBe("generating");
	});

	it("counts image versions from completed assets and ignores deleted slots", () => {
		const run = sectionAutomationRun({
			documentId: "doc-props",
			projectId: "project-1",
			sectionIds: ["section-1"],
			tasks: [
				task({
					assets: [imageAsset(0), imageAsset(1), imageAsset(2)],
					deletedAssetSlots: [1],
					id: "t1",
					status: "completed",
				}),
			],
		});
		expect(run.items[0]?.versionCount).toBe(2);
	});

	it("counts one video version per completed task instead of per historical rerun", () => {
		const run = sectionAutomationRun({
			documentId: "doc-props",
			outputKind: "video",
			projectId: "project-1",
			sectionIds: ["section-1"],
			tasks: [
				task({
					assets: [{ kind: "video", slotIndex: 0, url: "https://example.com/a.mp4" }],
					id: "t1",
					kind: "video",
					status: "completed",
				}),
				task({
					assets: [{ kind: "video", slotIndex: 0, url: "https://example.com/b.mp4" }],
					id: "t2",
					kind: "video",
					status: "completed",
					updatedAt: "2026-10-21T00:02:00.000Z",
				}),
			],
		});
		expect(run.items[0]?.versionCount).toBe(2);
	});

	it("marks primary selection and retryable failures", () => {
		const run = sectionAutomationRun({
			documentId: "doc-props",
			projectId: "project-1",
			sectionIds: ["section-1", "section-2"],
			selectedAssets: [
				{
					assetIndex: 0,
					id: "asset-1",
					kind: "image",
					resourceId: "section-1",
					resourceType: "prop",
					sourceDocumentId: "doc-props",
				},
			],
			tasks: [
				task({ id: "t1", sectionId: "section-1", status: "completed" }),
				task({ id: "t2", retryable: false, sectionId: "section-2", status: "failed" }),
			],
		});
		expect(run.items[0]?.hasPrimary).toBe(true);
		expect(run.items[1]?.retryable).toBe(false);
		expect(run.retryableSectionIds).toEqual([]);
	});

	it("reports the most recent batch id of this document", () => {
		const run = sectionAutomationRun({
			documentId: "doc-props",
			projectId: "project-1",
			sectionIds: ["section-1", "section-2"],
			tasks: [
				task({ batchId: "batch-old", id: "t1", sectionId: "section-1" }),
				task({
					batchId: "batch-new",
					createdAt: "2026-10-21T00:03:00.000Z",
					id: "t2",
					sectionId: "section-2",
					updatedAt: "2026-10-21T00:04:00.000Z",
				}),
				task({ batchId: "batch-other-doc", documentId: "doc-other", id: "t3" }),
			],
		});
		expect(run.activeBatchId).toBe("batch-new");
	});

	it("reports zero progress when the document has no sections", () => {
		const run = sectionAutomationRun({
			documentId: "doc-props",
			projectId: "project-1",
			sectionIds: [],
			tasks: [],
		});
		expect(run.total).toBe(0);
		expect(run.progress).toBe(0);
	});
});
