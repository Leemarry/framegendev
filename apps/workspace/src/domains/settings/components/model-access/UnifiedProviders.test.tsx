import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AggregateProviderDialog } from "./AggregateProviderDialog";
import { CustomProviderDialog } from "./CustomProviderDialog";
import { CustomProvidersSection } from "./CustomProvidersSection";
import { ProviderTestDialog } from "./ProviderTestDialog";
import { ModelCapabilitySummary } from "./ProviderDialogShared";
import { emptyCustomModel, type CustomProvider } from "../../api/custom-providers";

const api = vi.hoisted(() => ({
	list: vi.fn(),
	discover: vi.fn(),
	save: vi.fn(),
	validate: vi.fn(),
	template: vi.fn(),
	test: vi.fn(),
	export: vi.fn(),
	sync: vi.fn(),
}));
vi.mock("../../api/custom-providers", async (original) => ({
	...(await original<typeof import("../../api/custom-providers")>()),
	getCustomProviders: api.list,
	discoverCustomModels: api.discover,
	saveCustomProvider: api.save,
	validateCustomProvider: api.validate,
	getCustomProviderTemplate: api.template,
	testCustomProvider: api.test,
	exportCustomProvider: api.export,
	syncDSHProviders: api.sync,
}));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/domains/agent/api/agent", () => ({ isAgentRuntimeConfigKey: () => false }));
vi.mock("@/domains/generation/api/generation", () => ({
	generationModelsKey: "generation-models",
}));
vi.mock("../../api/settings", () => ({ generationProvidersKey: "generation-providers" }));

const video = {
	...emptyCustomModel("openai-video"),
	id: "opaque-model",
	name: "Server Video",
	capabilities: {
		input: ["text", "image"],
		output: ["video"],
		operations: ["generate"],
		params: { durations: ["5", "10"], ratios: ["16:9"], maxReferenceImages: 2 },
		unknown: true,
	},
	protocolGroup: "media",
	metadata: { vendorFlag: "keep" },
};
const provider: CustomProvider = {
	definition: {
		schemaVersion: 2,
		id: "relay",
		name: "Relay",
		baseURL: "https://relay.example/v1",
		enabled: true,
		mode: "aggregate",
		protocolGroups: { media: { adapter: "async-media" } },
		models: [video],
		metadata: { vendor: "keep" },
	},
	revision: "rev1",
	configured: true,
	tests: [],
};

beforeEach(() => {
	vi.clearAllMocks();
	api.save.mockResolvedValue(provider);
	api.list.mockResolvedValue({ providers: [] });
	api.sync.mockResolvedValue({
		available: false,
		added: [],
		adopted: [],
		updated: [],
		removed: [],
		skipped: [],
	});
});
afterEach(cleanup);

describe("unified providers", () => {
	it("shows boolean unknown capabilities and does not invent undeclared inputs", () => {
		render(<ModelCapabilitySummary model={{ ...video, capabilities: { unknown: true } }} />);
		expect(screen.getByText("能力未确认")).toBeInTheDocument();
		expect(screen.getByText(/输入：未声明.*输出：未声明/)).toBeInTheDocument();
	});
	it("shows automatic and imported providers together and exposes both creation actions", async () => {
		api.list.mockResolvedValue({
			providers: [
				provider,
				{
					...provider,
					definition: { ...provider.definition, id: "imported", name: "Imported", mode: "custom" },
				},
			],
		});
		render(
			<SWRConfig value={{ provider: () => new Map() }}>
				<CustomProvidersSection />
			</SWRConfig>,
		);
		expect(await screen.findByTestId("custom-provider-relay")).toBeInTheDocument();
		expect(screen.getByTestId("custom-provider-imported")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "自动获取" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "导入配置" })).toBeInTheDocument();
	});
	it("对齐 DSH 供应商：打开页面自动同步一次，列表按结果重拉", async () => {
		api.sync.mockResolvedValue({
			available: true,
			added: ["dsh-kkrich", "dsh-lk888"],
			adopted: [],
			updated: [],
			removed: [],
			skipped: [],
		});
		render(
			<SWRConfig value={{ provider: () => new Map() }}>
				<CustomProvidersSection />
			</SWRConfig>,
		);
		await waitFor(() => expect(api.sync).toHaveBeenCalledTimes(1));
		await waitFor(() => expect(api.list.mock.calls.length).toBeGreaterThan(1));
	});
	it("手动同步按钮会重新拉取 DSH 配置", async () => {
		render(
			<SWRConfig value={{ provider: () => new Map() }}>
				<CustomProvidersSection />
			</SWRConfig>,
		);
		await waitFor(() => expect(api.sync).toHaveBeenCalledTimes(1));
		fireEvent.click(screen.getByRole("button", { name: "从 DSH 同步" }));
		await waitFor(() => expect(api.sync).toHaveBeenCalledTimes(2));
	});
	it("由 DSH 同步生成的供应商标注来源并提示会被覆盖", async () => {
		api.list.mockResolvedValue({
			providers: [
				{
					...provider,
					definition: {
						...provider.definition,
						id: "dsh-kkrich",
						name: "kkrich",
						source: "dsh",
					},
				},
			],
		});
		render(
			<SWRConfig value={{ provider: () => new Map() }}>
				<CustomProvidersSection />
			</SWRConfig>,
		);
		expect(await screen.findByTestId("custom-provider-dsh-kkrich")).toBeInTheDocument();
		expect(screen.getByText(/DSH 同步 ·/)).toBeInTheDocument();
		expect(screen.getByText(/同步会覆盖/)).toBeInTheDocument();
	});
	it("never selects discovered models automatically and saves server capabilities intact", async () => {
		api.discover.mockResolvedValue({
			models: [video],
			protocolGroups: { media: { adapter: "async-media", vendorPrivate: true } },
			metadata: { vendor: "retain" },
		});
		render(<AggregateProviderDialog existing={[]} onClose={vi.fn()} onSaved={vi.fn()} />);
		expect(screen.queryByLabelText("获取模型使用的协议")).not.toBeInTheDocument();
		expect(screen.getByText("名称与 ID（可选）").closest("details")).not.toHaveAttribute("open");
		fireEvent.change(screen.getByLabelText("API Base URL"), {
			target: { value: "https://relay.example/v1" },
		});
		fireEvent.change(screen.getByLabelText("API Key"), { target: { value: "secret" } });
		fireEvent.click(screen.getByRole("button", { name: "获取模型列表" }));
		const checkbox = await screen.findByRole("checkbox", { name: /Server Video/ });
		expect(checkbox).not.toBeChecked();
		expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
		expect(screen.getByText(/能力未确认/)).toBeInTheDocument();
		fireEvent.click(checkbox);
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() => expect(api.save).toHaveBeenCalled());
		expect(api.save.mock.calls[0][0].definition.models).toEqual([video]);
		expect(api.save.mock.calls[0][0].definition.protocolGroups).toEqual({
			media: { adapter: "async-media", vendorPrivate: true },
		});
		expect(api.save.mock.calls[0][0].definition.metadata).toEqual({
			vendor: "retain",
			source: "discovery",
		});
		expect(api.discover.mock.calls[0][0]).not.toHaveProperty("protocol");
	});
	it("editing preserves existing models and private fields when discovery omits them", async () => {
		api.discover.mockResolvedValue({ models: [] });
		render(
			<AggregateProviderDialog
				provider={provider}
				existing={[provider]}
				onClose={vi.fn()}
				onSaved={vi.fn()}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "重新获取模型列表" }));
		await screen.findByRole("alert");
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() => expect(api.save).toHaveBeenCalled());
		expect(api.save.mock.calls[0][0].definition).toEqual(provider.definition);
	});
	it("validates imported JSON before saving and keeps credentials out of the summary", async () => {
		api.validate.mockResolvedValue(provider.definition);
		render(<CustomProviderDialog existing={[]} onClose={vi.fn()} onSaved={vi.fn()} />);
		expect(screen.queryByLabelText("模型 ID")).not.toBeInTheDocument();
		fireEvent.change(screen.getByLabelText("配置 JSON"), {
			target: { value: JSON.stringify({ ...provider.definition, apiKey: "import-secret" }) },
		});
		fireEvent.click(screen.getByRole("button", { name: "校验配置" }));
		const summary = await screen.findByTestId("provider-import-summary");
		expect(within(summary).getByText(/Relay/)).toBeInTheDocument();
		expect(summary).not.toHaveTextContent("import-secret");
		expect(screen.getByLabelText("配置 JSON")).not.toHaveValue(
			expect.stringContaining("import-secret"),
		);
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() => expect(api.save).toHaveBeenCalled());
		expect(api.save.mock.calls[0][0]).toEqual({
			definition: provider.definition,
			apiKey: "import-secret",
			revision: undefined,
		});
	});
	it("tests a chosen video model with declared parameters and typed reference roles", async () => {
		api.test.mockResolvedValue({
			modelId: video.id,
			protocol: video.protocol,
			operation: "generate",
			passed: true,
			message: "OK",
			revision: "rev1",
			artifacts: [{ kind: "video", mimeType: "video/mp4", bytes: 1024 }],
			testedAt: "2026-10-25T00:00:00Z",
		});
		render(<ProviderTestDialog provider={provider} onClose={vi.fn()} onTested={vi.fn()} />);
		fireEvent.change(screen.getByLabelText("时长（秒）"), { target: { value: "10" } });
		fireEvent.change(screen.getByLabelText("画面比例"), { target: { value: "16:9" } });
		fireEvent.change(screen.getByLabelText("参考图片 URL（每行一个）"), {
			target: { value: "https://assets.example/reference.png" },
		});
		fireEvent.click(screen.getByRole("button", { name: "开始真实调用测试" }));
		expect(await screen.findByRole("status")).toHaveTextContent("测试通过");
		expect(screen.getByText(new RegExp("video/mp4.*1024"))).toBeInTheDocument();
		expect(api.test.mock.calls[0][1]).toMatchObject({
			modelId: "opaque-model",
			params: { duration: "10", aspectRatio: "16:9" },
			referenceMedia: [
				{ kind: "image", role: "reference", url: "https://assets.example/reference.png" },
			],
		});
	});
});
