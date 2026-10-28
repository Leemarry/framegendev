import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { emptyCustomModel, type CustomProvider } from "../../api/custom-providers";
import { ProviderTestDialog } from "./ProviderTestDialog";

const api = vi.hoisted(() => ({ test: vi.fn() }));
vi.mock("../../api/custom-providers", async (original) => ({
	...(await original<typeof import("../../api/custom-providers")>()),
	testCustomProvider: api.test,
}));

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

it("resumes a pending model test without a second paid submission", async () => {
	const provider: CustomProvider = {
		definition: {
			schemaVersion: 2,
			id: "relay",
			name: "Relay",
			baseURL: "https://relay.example/v1",
			enabled: true,
			models: [
				{
					...emptyCustomModel(),
					id: "video",
					name: "Video",
					kind: "video",
					protocol: "openai-video",
					generation: true,
				},
			],
		},
		revision: "rev1",
		configured: true,
		tests: [
			{
				modelId: "video",
				protocol: "openai-video",
				operation: "generate",
				passed: false,
				pending: true,
				taskId: "route:task-1",
				message: "仍在运行",
				testedAt: "2026-10-25T00:00:00Z",
				revision: "rev1",
			},
		],
	};
	api.test.mockResolvedValue({ ...provider.tests[0], pending: false, message: "模型额度不足" });
	render(
		<ProviderTestDialog
			provider={provider}
			onClose={vi.fn()}
			onTested={vi.fn().mockResolvedValue(undefined)}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "继续查询当前任务" }));
	await waitFor(() => expect(api.test).toHaveBeenCalledOnce());
	expect(api.test.mock.calls[0][1]).toMatchObject({ taskId: "route:task-1", modelId: "video" });
});
