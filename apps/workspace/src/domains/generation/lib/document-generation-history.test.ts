import { beforeEach, expect, it, vi } from "vitest";
import { getGenerationTasks, type GenerationTask } from "@/domains/generation/api/generation";
import {
	documentGenerationVersions,
	loadDocumentGenerationHistory,
} from "./document-generation-history";

vi.mock("@/domains/generation/api/generation", () => ({ getGenerationTasks: vi.fn() }));
const task = (id: string, overrides: Partial<GenerationTask> = {}): GenerationTask =>
	({
		id,
		projectId: "p",
		documentId: "d",
		sectionId: "section_a",
		kind: "image",
		status: "completed",
		createdAt: id,
		updatedAt: "2099",
		assets: [],
		...overrides,
	}) as GenerationTask;
beforeEach(() => vi.clearAllMocks());
it("numbers actual asset slots across tasks, preserves holes, ignores updatedAt and isolates same-title books", () => {
	const first = task("1", {
		assets: [0, 1, 2].map((slotIndex) => ({ kind: "image", url: `/one-${slotIndex}`, slotIndex })),
	});
	const second = task("2", {
		assets: [0, 1].map((slotIndex) => ({ kind: "image", url: `/two-${slotIndex}`, slotIndex })),
	});
	const unrelated = task("3", { documentId: "other", assets: [{ kind: "image", url: "/other" }] });
	expect(
		documentGenerationVersions([second, first, first, unrelated], "p", "d", "section_a").map(
			(item) => item.key,
		),
	).toEqual(["1:0", "1:1", "1:2", "2:0", "2:1"]);
	first.deletedAssetSlots = [1];
	first.assets.splice(1, 1);
	expect(
		documentGenerationVersions([second, first], "p", "d", "section_a").map((item) => item.key),
	).toEqual(["1:0", "1:2", "2:0", "2:1"]);
	expect(
		documentGenerationVersions([{ ...second, status: "failed" }], "p", "d", "section_a"),
	).toEqual([]);
});
it("loads beyond the default 200, de-duplicates pages and stops only on a short page", async () => {
	const full = Array.from({ length: 500 }, (_, i) => task(String(i)));
	vi.mocked(getGenerationTasks)
		.mockResolvedValueOnce({ tasks: full })
		.mockResolvedValueOnce({ tasks: [full[499], task("500")] });
	expect(await loadDocumentGenerationHistory("p")).toHaveLength(501);
	expect(getGenerationTasks).toHaveBeenNthCalledWith(2, null, "image", undefined, "p", {
		limit: 500,
		offset: 500,
	});
});
it("does not publish a partial history as complete when a later page fails", async () => {
	vi.mocked(getGenerationTasks)
		.mockResolvedValueOnce({ tasks: Array.from({ length: 500 }, (_, i) => task(String(i))) })
		.mockRejectedValueOnce(new Error("offline"));
	await expect(loadDocumentGenerationHistory("p")).rejects.toThrow("offline");
});
