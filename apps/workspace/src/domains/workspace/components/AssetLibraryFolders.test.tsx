import { describe, expect, it } from "vitest";
import type { AssetLibraryFolder } from "@/domains/workspace/api/library-folders";
import { folderDestinationOptions } from "./AssetLibraryFolders";

const folder = (id: string, name: string, parentId = ""): AssetLibraryFolder => ({
	createdAt: "2026-06-01T09:00:00Z",
	id,
	name,
	parentId,
	projectId: "project-1",
	updatedAt: "2026-06-01T09:00:00Z",
});

describe("folderDestinationOptions", () => {
	const folders = [
		folder("characters", "角色"),
		folder("portraits", "角色立绘", "characters"),
		folder("scenes", "场景"),
	];

	it("keeps every folder for an empty query", () => {
		expect(folderDestinationOptions(folders, "  ").map(({ folder: item }) => item.id)).toEqual([
			"scenes",
			"characters",
			"portraits",
		]);
	});

	it("matches a folder name and its descendants by path", () => {
		expect(folderDestinationOptions(folders, "角色").map(({ folder: item }) => item.id)).toEqual([
			"characters",
			"portraits",
		]);
		expect(folderDestinationOptions(folders, "立绘").map(({ folder: item }) => item.id)).toEqual([
			"portraits",
		]);
	});

	it("returns no options when nothing matches", () => {
		expect(folderDestinationOptions(folders, "不存在")).toEqual([]);
	});
});
