import { describe, expect, it } from "vitest";
import type { AssetLibraryFolder } from "@/domains/workspace/api/library-folders";
import { summarizeAssetFolderLoads } from "./asset-folder-load";

const folder = (id: string, projectId: string): AssetLibraryFolder => ({
	id,
	projectId,
	parentId: "",
	name: id,
	createdAt: "",
	updatedAt: "",
});

describe("summarizeAssetFolderLoads", () => {
	it("merges successful scopes and reports failed project names", () => {
		const summary = summarizeAssetFolderLoads(
			[
				{ projectId: "", projectName: "跨项目汇总" },
				{ projectId: "project-a", projectName: "项目甲" },
				{ projectId: "project-b", projectName: "项目乙" },
			],
			[
				{ status: "fulfilled", value: { folders: [folder("all", "project-a")] } },
				{ status: "fulfilled", value: { folders: [folder("a", "project-a")] } },
				{ status: "rejected", reason: new Error("folder request failed") },
			],
		);

		expect(summary.folders.map((item) => item.id)).toEqual(["all", "a"]);
		expect(summary.failures).toEqual([{ projectId: "project-b", projectName: "项目乙" }]);
	});

	it("ignores results without a matching scope and keeps empty successes empty", () => {
		const summary = summarizeAssetFolderLoads(
			[{ projectId: "project-a", projectName: "项目甲" }],
			[
				{ status: "fulfilled", value: { folders: [] } },
				{ status: "rejected", reason: new Error("stray result") },
			],
		);
		expect(summary.folders).toEqual([]);
		expect(summary.failures).toEqual([]);
	});
});
