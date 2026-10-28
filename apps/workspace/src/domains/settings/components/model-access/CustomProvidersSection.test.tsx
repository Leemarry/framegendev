import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deriveProviderId } from "./AggregateProviderDialog";
import { CustomProvidersSection } from "./CustomProvidersSection";
import { emptyCustomModel, type CustomProvider } from "../../api/custom-providers";
const api = vi.hoisted(() => ({
	list: vi.fn(),
	save: vi.fn(),
	clear: vi.fn(),
	remove: vi.fn(),
	confirm: vi.fn(),
	export: vi.fn(),
}));
vi.mock("../../api/custom-providers", async (original) => ({
	...(await original<typeof import("../../api/custom-providers")>()),
	getCustomProviders: api.list,
	saveCustomProvider: api.save,
	clearCustomProviderKey: api.clear,
	deleteCustomProvider: api.remove,
	exportCustomProvider: api.export,
}));
vi.mock("@/shared/components/callable/ConfirmDialog", () => ({ confirmDialog: api.confirm }));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/domains/agent/api/agent", () => ({ isAgentRuntimeConfigKey: () => false }));
vi.mock("@/domains/generation/api/generation", () => ({
	generationModelsKey: "generation-models",
}));
vi.mock("../../api/settings", () => ({ generationProvidersKey: "generation-providers" }));
const provider: CustomProvider = {
	definition: {
		schemaVersion: 1,
		id: "legacy",
		name: "Legacy",
		baseURL: "https://relay.example/v1",
		enabled: true,
		models: [
			{ ...emptyCustomModel(), id: "text", name: "Text" },
			{ ...emptyCustomModel("openai-video"), id: "video", name: "Video" },
		],
		metadata: { private: 9 },
	},
	revision: "rev1",
	configured: true,
	masked: "sk-***",
	tests: [
		{
			modelId: "text",
			protocol: "openai-completions",
			operation: "text",
			passed: true,
			message: "OK",
			testedAt: "2026-10-25T00:00:00Z",
		},
	],
};
const open = () =>
	render(
		<SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
			<CustomProvidersSection>
				<article>内置供应商</article>
			</CustomProvidersSection>
		</SWRConfig>,
	);
beforeEach(() => {
	vi.clearAllMocks();
	api.list.mockResolvedValue({ providers: [provider] });
	api.confirm.mockResolvedValue(true);
	api.save.mockResolvedValue(provider);
});
afterEach(cleanup);
describe("provider cards", () => {
	it.each(["rev1", undefined])(
		"marks a prior or missing revision (%s) as history",
		async (revision) => {
			api.list.mockResolvedValue({
				providers: [
					{ ...provider, revision: "rev2", tests: [{ ...provider.tests[0]!, revision }] },
				],
			});
			open();
			const card = await screen.findByTestId("custom-provider-legacy");
			expect(card).toHaveTextContent("当前配置未测试");
			expect(card).toHaveTextContent("历史测试通过");
		},
	);
	it("marks only an exact matching revision as a current successful test", async () => {
		api.list.mockResolvedValue({
			providers: [{ ...provider, tests: [{ ...provider.tests[0]!, revision: provider.revision }] }],
		});
		open();
		const card = await screen.findByTestId("custom-provider-legacy");
		expect(card).toHaveTextContent("测试通过");
		expect(card).not.toHaveTextContent("历史测试通过");
	});
	it("shows legacy models alongside built-ins with independent test status", async () => {
		open();
		const card = await screen.findByTestId("custom-provider-legacy");
		expect(screen.getByText("内置供应商")).toBeInTheDocument();
		expect(card).toHaveTextContent("旧版配置");
		expect(card).toHaveTextContent("文本 1 / 视频 1");
		expect(within(card).getByText("未测试")).toBeInTheDocument();
		expect(card).toHaveTextContent("测试通过");
	});
	it("opens testing directly on the selected model", async () => {
		open();
		const card = await screen.findByTestId("custom-provider-legacy");
		fireEvent.click(within(card).getByText("模型与测试状态（2）"));
		fireEvent.click(screen.getByRole("button", { name: "测试 Video" }));
		expect(screen.getByLabelText("测试模型")).toHaveValue("1");
	});
	it("preserves every definition field when toggling enabled state", async () => {
		open();
		await screen.findByTestId("custom-provider-legacy");
		fireEvent.click(screen.getByRole("button", { name: "停用" }));
		await waitFor(() =>
			expect(api.save).toHaveBeenCalledWith(
				{ definition: { ...provider.definition, enabled: false }, revision: "rev1" },
				"legacy",
			),
		);
	});
	it("requires the existing confirmation before clearing credentials or deleting a provider", async () => {
		api.confirm.mockResolvedValue(false);
		open();
		await screen.findByTestId("custom-provider-legacy");
		fireEvent.click(screen.getByRole("button", { name: "清除 Key" }));
		fireEvent.click(screen.getByRole("button", { name: "删除" }));
		await waitFor(() => expect(api.confirm).toHaveBeenCalledTimes(2));
		expect(api.clear).not.toHaveBeenCalled();
		expect(api.remove).not.toHaveBeenCalled();
	});
	it("allows no-auth models to be tested while keeping unknown models disabled", async () => {
		api.list.mockResolvedValue({
			providers: [
				{
					...provider,
					configured: false,
					definition: {
						...provider.definition,
						auth: { type: "none" },
						models: [
							...provider.definition.models,
							{ ...emptyCustomModel(), id: "unknown", name: "Unknown", kind: "unknown" },
						],
					},
				},
			],
		});
		open();
		const card = await screen.findByTestId("custom-provider-legacy");
		fireEvent.click(within(card).getByText("模型与测试状态（3）"));
		expect(screen.getByRole("button", { name: "测试 Text" })).toBeEnabled();
		expect(card).not.toHaveTextContent("未配置密钥");
		expect(screen.getByRole("button", { name: "测试 Unknown" })).toBeDisabled();
	});
});

describe("generated provider IDs", () => {
	it("handles non-Latin and numeric hostnames and avoids collisions", () => {
		expect(deriveProviderId("供应商", ["provider", "provider-2"])).toBe("provider-3");
		expect(deriveProviderId("123.example", [])).toBe("provider-123-example");
		expect(deriveProviderId("relay.example", ["relay-example"])).toBe("relay-example-2");
	});
});
