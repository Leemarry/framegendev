import { beforeEach, describe, expect, it } from "vitest";
import type { GenerationBatchResponse } from "@/domains/generation/api/generation";
import { pendingResourceGenerationStatus } from "@/domains/generation/lib/resource-generation-status";
import { useMediaGenerationStore } from "@/domains/generation/stores/media-generation";
import {
	applyBatchGenerationReceipt,
	markBatchGenerationSubmitFailed,
	markBatchGenerationSubmitting,
	pruneSettledOptimisticStatuses,
} from "./batch-generation-status";

const statuses = () => useMediaGenerationStore.getState().optimisticStatuses;

const receipt: GenerationBatchResponse = {
	id: "batch-1",
	status: "partial",
	total: 3,
	accepted: 1,
	failed: 2,
	items: [
		{ id: "resource-a", index: 0, taskId: "task-a", status: "submitted" },
		{ id: "resource-b", index: 1, status: "failed", error: "模型拒绝" },
		{ id: "", index: 2, status: "failed", error: "空 id 忽略" },
	],
};

beforeEach(() => {
	useMediaGenerationStore.setState({ optimisticStatuses: {} });
});

describe("markBatchGenerationSubmitting", () => {
	it("marks every selected resource as pending before the server answers", () => {
		markBatchGenerationSubmitting(["resource-a", " resource-b ", ""]);

		expect(statuses()["resource-a"]).toMatchObject({
			kind: "pending",
			taskId: "local:resource-a",
			message: "正在提交生成任务",
		});
		expect(statuses()["resource-b"]).toMatchObject({ kind: "pending", taskId: "local:resource-b" });
		expect(Object.keys(statuses())).toHaveLength(2);
	});
});

describe("applyBatchGenerationReceipt", () => {
	it("switches accepted items to the real task and marks rejected items failed", () => {
		applyBatchGenerationReceipt(receipt);

		expect(statuses()["resource-a"]).toMatchObject({ kind: "pending", taskId: "task-a" });
		expect(statuses()["resource-b"]).toMatchObject({
			kind: "failed",
			taskId: "batch:batch-1:resource-b",
			message: "模型拒绝",
		});
		expect(statuses()[""]).toBeUndefined();
	});

	it("keeps queued items pending even though the server has no task id yet", () => {
		applyBatchGenerationReceipt({
			id: "batch-2",
			status: "queued",
			total: 2,
			accepted: 2,
			failed: 0,
			items: [
				{ id: "resource-c", index: 0, status: "queued" },
				{ id: "resource-d", index: 1, status: "optimizing", message: "正在优化提示词" },
			],
		});

		// 异步受理不返回 taskId，若按 taskId 判成败会把整批错标为失败。
		expect(statuses()["resource-c"]).toMatchObject({
			kind: "pending",
			taskId: "batch:batch-2:resource-c",
			message: "已排队，等待提交",
		});
		expect(statuses()["resource-d"]).toMatchObject({
			kind: "pending",
			message: "正在优化提示词",
		});
	});
});

describe("markBatchGenerationSubmitFailed", () => {
	it("marks resources failed when the request never reached the server", () => {
		markBatchGenerationSubmitFailed(["resource-a"], "网络错误");

		expect(statuses()["resource-a"]).toMatchObject({
			kind: "failed",
			taskId: "local:resource-a",
			message: "网络错误",
		});
	});

	it("keeps the placeholder pending when the submission result is unknown", () => {
		markBatchGenerationSubmitFailed(["resource-a"], "timeout", { uncertain: true });

		expect(statuses()["resource-a"]).toMatchObject({
			kind: "pending",
			message: "提交结果未知，请核对创作台任务",
		});
	});
});

describe("pruneSettledOptimisticStatuses", () => {
	it("clears the optimistic layer once a real status is at least as new", () => {
		markBatchGenerationSubmitting(["resource-a", "resource-b"]);
		useMediaGenerationStore.getState().markGenerating("resource-b", {
			taskId: "local:resource-b",
			message: "旧状态",
		});

		pruneSettledOptimisticStatuses(
			new Map([
				[
					"resource-a",
					pendingResourceGenerationStatus({ taskId: "task-a", updatedAt: "2099-01-01T00:00:00Z" }),
				],
			]),
		);

		expect(statuses()["resource-a"]).toBeUndefined();
		expect(statuses()["resource-b"]).toBeDefined();
	});
});
