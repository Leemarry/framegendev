import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectAsset } from "@/domains/workspace/api/project-assets";
import type { WorkspaceStatePayload } from "@/domains/workspace/api/workspace";
import { useDocumentsStore } from "@/domains/documents/stores";
import { DocumentStateSync } from "./DocumentStateSync";

const swr = vi.hoisted(() => ({
	state: {
		data: undefined as WorkspaceStatePayload | undefined,
		isLoading: true,
		error: undefined as unknown,
		mutate: vi.fn(),
	},
	assets: {
		data: undefined as { assets: unknown[] } | undefined,
		isLoading: true,
		error: undefined as unknown,
		mutate: vi.fn(),
	},
}));

// 组件里有两个 SWR：工作区状态（/workspace/state）和资产列表（/assets）。
vi.mock("swr", () => ({
	default: (key: string | null) =>
		typeof key === "string" && key.endsWith("/assets") ? swr.assets : swr.state,
}));
vi.mock("./DocumentConflictNotice", () => ({ DocumentConflictNotice: () => null }));

const workspaceState: WorkspaceStatePayload = {
	projectId: "project-a",
	workspaceDir: "/isolated/project-a",
	documents: [],
	operationLog: [],
	folders: [],
};

describe("DocumentStateSync loading lifecycle", () => {
	beforeEach(() => {
		vi.stubGlobal("EventSource", undefined);
		localStorage.clear();
		useDocumentsStore.getState().prepareWorkspaceLoad("Waiting");
		swr.state.data = undefined;
		swr.state.isLoading = true;
		swr.state.error = undefined;
		swr.assets.data = undefined;
		swr.assets.error = undefined;
	});

	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
	});

	it("keeps completed layout hydration ready when the loading effect follows it", () => {
		swr.state.data = workspaceState;
		swr.assets.data = { assets: [] };
		render(<DocumentStateSync projectId="project-a" />);

		expect(useDocumentsStore.getState()).toMatchObject({
			projectId: "project-a",
			workspaceDir: "/isolated/project-a",
			syncStatus: "synced",
		});
	});

	it("hydrates the asset list from its own request", () => {
		swr.state.data = workspaceState;
		swr.assets.data = {
			assets: [{ id: "asset-1", kind: "image", filename: "参考.png", folderId: null }],
		};
		render(<DocumentStateSync projectId="project-a" />);

		expect(useDocumentsStore.getState().assets.map((asset: ProjectAsset) => asset.id)).toEqual([
			"asset-1",
		]);
	});

	it("waits for the asset list instead of clearing the project tree", () => {
		// 状态包已经不带资产了：资产没回来之前灌库会把树清空。
		swr.state.data = workspaceState;
		render(<DocumentStateSync projectId="project-a" />);

		expect(useDocumentsStore.getState()).toMatchObject({
			projectId: null,
			syncStatus: "syncing",
		});
	});

	it("still hydrates documents when the asset request fails", () => {
		swr.state.data = workspaceState;
		swr.assets.error = new Error("assets unavailable");
		render(<DocumentStateSync projectId="project-a" />);

		expect(useDocumentsStore.getState()).toMatchObject({
			projectId: "project-a",
			syncStatus: "synced",
		});
	});

	it("keeps an unloaded project waiting and clears the previous workspace", () => {
		useDocumentsStore.getState().hydrateWorkspaceState([], [], "/isolated/old", "old");
		render(<DocumentStateSync projectId="project-a" />);

		expect(useDocumentsStore.getState()).toMatchObject({
			projectId: null,
			workspaceDir: "",
			syncStatus: "syncing",
		});
	});
});
