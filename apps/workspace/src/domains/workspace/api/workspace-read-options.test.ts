import { beforeEach, expect, it, vi } from "vitest";
import httpClient from "@/shared/lib/http";
import { getWorkspaceDocuments, getWorkspaceState } from "./workspace";

vi.mock("@/shared/lib/http", () => ({
	default: { delete: vi.fn(), get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn() },
}));

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(httpClient.get).mockResolvedValue({
		data: { documents: [], operationLog: [] },
		success: true,
		code: 0,
		message: "",
	} as never);
});

const lastParams = () =>
	vi.mocked(httpClient.get).mock.calls.at(-1)?.[1] as
		| { params?: Record<string, string> }
		| undefined;

it("reads carry the asset list unless asked not to", async () => {
	await getWorkspaceState("project-a");
	expect(lastParams()?.params).toBeUndefined();

	await getWorkspaceState("project-a", { includeAssets: false });
	expect(lastParams()?.params).toEqual({ includeAssets: "false" });
});

it("scoped document reads keep their ids and can skip assets", async () => {
	await getWorkspaceDocuments("project-a", ["doc-1"]);
	expect(lastParams()?.params).toEqual({ ids: "doc-1" });

	await getWorkspaceDocuments("project-a", ["doc-1"], { includeAssets: false });
	expect(lastParams()?.params).toEqual({ ids: "doc-1", includeAssets: "false" });
});
