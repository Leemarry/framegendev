import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import useSWR, { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AggregateProviderDialog, deriveProviderId } from "./AggregateProviderDialog";
import { CustomProvidersSection } from "./CustomProvidersSection";
import {
	customProvidersKey,
	emptyCustomModel,
	type CustomProvider,
} from "../../api/custom-providers";

const mocks = vi.hoisted(() => ({
	save: vi.fn(),
	discover: vi.fn(),
	confirm: vi.fn(),
	clear: vi.fn(),
	remove: vi.fn(),
	list: vi.fn(),
	test: vi.fn(),
}));
vi.mock("../../api/custom-providers", async (original) => ({
	...(await original<typeof import("../../api/custom-providers")>()),
	saveCustomProvider: mocks.save,
	discoverCustomModels: mocks.discover,
	clearCustomProviderKey: mocks.clear,
	deleteCustomProvider: mocks.remove,
	getCustomProviders: mocks.list,
	testCustomProvider: mocks.test,
}));
vi.mock("@/shared/components/callable/ConfirmDialog", () => ({ confirmDialog: mocks.confirm }));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
// 两个对话框都依赖 agent / generation 的 SWR key，测试里不需要真实请求。
vi.mock("@/domains/agent/api/agent", () => ({
	isAgentRuntimeConfigKey: "agent-runtime",
}));
vi.mock("@/domains/generation/api/generation", () => ({
	generationModelsKey: "generation-models",
}));
vi.mock("../../api/settings", () => ({ generationProvidersKey: "generation-providers" }));

const aggregateProvider: CustomProvider = {
	definition: {
		schemaVersion: 1,
		id: "relay-a",
		name: "中转站 A",
		baseURL: "https://relay.example.com/v1",
		enabled: true,
		mode: "aggregate",
		models: [{ ...emptyCustomModel(), id: "gpt-4o", name: "GPT-4o" }],
	},
	revision: "rev-agg",
	configured: true,
	masked: "••••••••",
	tests: [],
};

const customProvider: CustomProvider = {
	definition: {
		schemaVersion: 1,
		id: "demo",
		name: "手工供应商",
		baseURL: "https://example.com/v1",
		enabled: true,
		mode: "custom",
		models: [{ ...emptyCustomModel(), id: "model-1", name: "First model" }],
	},
	revision: "rev-custom",
	configured: true,
	masked: "••••••••",
	tests: [],
};

const renderSection = (
	mode: "aggregate" | "custom",
	addLabel: string,
	providers: CustomProvider[],
) =>
	render(
		<SWRConfig value={{ provider: () => new Map(), fallback: {} }}>
			<CustomProvidersSection
				mode={mode}
				title={mode === "aggregate" ? "聚合平台接入" : "自定义供应商"}
				description="测试区块"
				testid={`${mode}-section`}
				addLabel={addLabel}
			/>
			<Seed providers={providers} />
		</SWRConfig>,
	);

/** 直接给 SWR 缓存塞数据，避免依赖真实请求。 */
function Seed({ providers }: { providers: CustomProvider[] }) {
	useSWR(customProvidersKey, async () => ({ providers }));
	return null;
}

describe("deriveProviderId", () => {
	it("把英文名称转成合法 id", () => {
		expect(deriveProviderId("Relay A", [])).toBe("relay-a");
	});

	it("中文名回退到 provider，并避开已占用", () => {
		expect(deriveProviderId("中转站 A", [])).toBe("provider");
		expect(deriveProviderId("中转站 A", ["provider"])).toBe("provider-2");
		expect(deriveProviderId("中转站 A", ["provider", "provider-2"])).toBe("provider-3");
	});

	it("以数字开头的名称补前缀，保证 ^[a-z] 成立", () => {
		expect(deriveProviderId("123 relay", [])).toBe("provider-123-relay");
	});
});

describe("provider sections split by connection mode", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.list.mockResolvedValue({ providers: [aggregateProvider, customProvider] });
	});
	afterEach(cleanup);

	it("聚合区块只显示聚合供应商，按钮是「添加聚合供应商」", async () => {
		renderSection("aggregate", "添加聚合供应商", [aggregateProvider, customProvider]);
		expect(await screen.findByTestId("custom-provider-relay-a")).toBeInTheDocument();
		expect(screen.queryByTestId("custom-provider-demo")).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: "添加聚合供应商" })).toBeInTheDocument();
	});

	it("自定义区块只显示自定义供应商，按钮是「添加自定义供应商」", async () => {
		renderSection("custom", "添加自定义供应商", [aggregateProvider, customProvider]);
		expect(await screen.findByTestId("custom-provider-demo")).toBeInTheDocument();
		expect(screen.queryByTestId("custom-provider-relay-a")).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: "添加自定义供应商" })).toBeInTheDocument();
	});

	it("聚合供应商卡片标注「自动获取」，自定义标注「手动配置」", async () => {
		renderSection("aggregate", "添加聚合供应商", [aggregateProvider]);
		expect(await screen.findByText(/自动获取/)).toBeInTheDocument();
		cleanup();
		renderSection("custom", "添加自定义供应商", [customProvider]);
		expect(await screen.findByText(/手动配置/)).toBeInTheDocument();
	});

	it("老数据没有 mode 时按自定义供应商显示", async () => {
		const legacy: CustomProvider = {
			...customProvider,
			definition: { ...customProvider.definition, mode: undefined },
		};
		renderSection("custom", "添加自定义供应商", [legacy]);
		expect(await screen.findByTestId("custom-provider-demo")).toBeInTheDocument();
	});

	it("点击「添加聚合供应商」打开的是聚合对话框，没有模型卡片", async () => {
		renderSection("aggregate", "添加聚合供应商", []);
		fireEvent.click(await screen.findByRole("button", { name: "添加聚合供应商" }));
		expect(await screen.findByRole("dialog")).toBeInTheDocument();
		expect(screen.getByText("添加聚合供应商", { selector: "h2" })).toBeInTheDocument();
		expect(screen.queryByLabelText("模型 ID")).not.toBeInTheDocument();
	});
});

describe("aggregate provider dialog", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});
	afterEach(cleanup);

	it("发现模型后默认全选，并给出推断的种类", async () => {
		mocks.discover.mockResolvedValue({
			models: [
				{ id: "gpt-4o", name: "GPT-4o" },
				{ id: "gpt-image-1", name: "gpt-image-1" },
				{ id: "text-embedding-3-small", name: "Embedding" },
			],
		});
		render(<AggregateProviderDialog existing={[]} onClose={vi.fn()} onSaved={vi.fn()} />);
		fireEvent.change(screen.getByLabelText("供应商名称"), { target: { value: "Relay A" } });
		fireEvent.change(screen.getByLabelText("API Base URL"), {
			target: { value: "https://relay.example.com/v1" },
		});
		fireEvent.click(screen.getByRole("button", { name: "获取模型列表" }));
		expect(await screen.findByText("发现 2 个可用模型，已选 2 个")).toBeInTheDocument();
		expect(screen.getByText(/已跳过 1 个非生成模型/)).toBeInTheDocument();
		expect(screen.getAllByText("文本").length).toBeGreaterThan(0);
		expect(screen.getAllByText("图片").length).toBeGreaterThan(0);
	});

	it("重新获取模型列表时保留已有勾选，新模型不自动勾选", async () => {
		mocks.discover
			.mockResolvedValueOnce({
				models: [
					{ id: "gpt-4o", name: "GPT-4o" },
					{ id: "deepseek-v4-pro", name: "DeepSeek V4 Pro" },
					{ id: "claude-opus-4-8", name: "Claude Opus 4.8" },
				],
			})
			.mockResolvedValueOnce({
				models: [
					{ id: "gpt-4o", name: "GPT-4o" },
					{ id: "deepseek-v4-pro", name: "DeepSeek V4 Pro" },
					{ id: "claude-opus-4-8", name: "Claude Opus 4.8" },
					{ id: "kimi-k2", name: "Kimi K2" },
				],
			});
		render(<AggregateProviderDialog existing={[]} onClose={vi.fn()} onSaved={vi.fn()} />);
		fireEvent.change(screen.getByLabelText("API Base URL"), {
			target: { value: "https://relay.example.com/v1" },
		});
		fireEvent.click(screen.getByRole("button", { name: "获取模型列表" }));
		await screen.findByText(/发现 3 个可用模型，已选 3 个/);

		// 手工取消一个，模拟「我只想要这几个」。
		fireEvent.click(screen.getByRole("checkbox", { name: /Claude Opus 4.8/ }));
		expect(screen.getByText(/发现 3 个可用模型，已选 2 个/)).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: "重新获取模型列表" }));
		expect(await screen.findByText(/发现 4 个可用模型，已选 2 个/)).toBeInTheDocument();
		expect(
			screen.getByText("已保留你之前的勾选，新出现的 1 个模型未自动勾选。"),
		).toBeInTheDocument();
		expect(screen.getByText("Kimi K2")).toBeInTheDocument();
		expect(screen.getByRole("checkbox", { name: /Kimi K2/ })).not.toBeChecked();
		expect(screen.getByRole("checkbox", { name: /Claude Opus 4.8/ })).not.toBeChecked();
		expect(screen.getByRole("checkbox", { name: /GPT-4o/ })).toBeChecked();
	});

	it("保存时写入 mode: aggregate 与推断后的模型", async () => {
		mocks.discover.mockResolvedValue({ models: [{ id: "gpt-4o", name: "GPT-4o" }] });
		mocks.save.mockResolvedValue(aggregateProvider);
		render(<AggregateProviderDialog existing={[]} onClose={vi.fn()} onSaved={vi.fn()} />);
		fireEvent.change(screen.getByLabelText("供应商名称"), { target: { value: "Relay A" } });
		fireEvent.change(screen.getByLabelText("API Base URL"), {
			target: { value: "https://relay.example.com/v1" },
		});
		fireEvent.change(screen.getByLabelText("API Key"), { target: { value: "sk-test" } });
		fireEvent.click(screen.getByRole("button", { name: "获取模型列表" }));
		await screen.findByText(/发现 1 个可用模型/);
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() => expect(mocks.save).toHaveBeenCalled());
		const payload = mocks.save.mock.calls[0][0];
		expect(payload.definition.mode).toBe("aggregate");
		expect(payload.definition.id).toBe("relay-a");
		expect(payload.definition.models).toHaveLength(1);
		expect(payload.definition.models[0]).toMatchObject({ id: "gpt-4o", kind: "text" });
		expect(payload.apiKey).toBe("sk-test");
	});

	it("没获取模型就保存会被拦下", async () => {
		render(<AggregateProviderDialog existing={[]} onClose={vi.fn()} onSaved={vi.fn()} />);
		fireEvent.change(screen.getByLabelText("供应商名称"), { target: { value: "Relay A" } });
		fireEvent.change(screen.getByLabelText("API Base URL"), {
			target: { value: "https://relay.example.com/v1" },
		});
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		expect(await screen.findByRole("alert")).toHaveTextContent("请先获取模型列表");
		expect(mocks.save).not.toHaveBeenCalled();
	});

	it("搜索框按名称或 ID 过滤模型列表", async () => {
		mocks.discover.mockResolvedValue({
			models: [
				{ id: "gpt-4o", name: "GPT-4o" },
				{ id: "deepseek-v4-pro", name: "DeepSeek V4 Pro" },
				{ id: "claude-opus-4-8", name: "Claude Opus 4.8" },
			],
		});
		render(<AggregateProviderDialog existing={[]} onClose={vi.fn()} onSaved={vi.fn()} />);
		fireEvent.change(screen.getByLabelText("API Base URL"), {
			target: { value: "https://relay.example.com/v1" },
		});
		fireEvent.click(screen.getByRole("button", { name: "获取模型列表" }));
		await screen.findByText(/发现 3 个可用模型/);

		fireEvent.change(screen.getByLabelText("搜索模型"), { target: { value: "deepseek" } });
		expect(screen.getByText("DeepSeek V4 Pro")).toBeInTheDocument();
		expect(screen.queryByText("GPT-4o")).not.toBeInTheDocument();
		expect(screen.getByRole("status")).toHaveTextContent("筛出 1 个模型（共 3 个）");

		fireEvent.change(screen.getByLabelText("搜索模型"), { target: { value: "gpt-4o" } });
		expect(screen.getByText("GPT-4o")).toBeInTheDocument();
		expect(screen.queryByText("Claude Opus 4.8")).not.toBeInTheDocument();

		fireEvent.change(screen.getByLabelText("搜索模型"), { target: { value: "不存在" } });
		expect(screen.getByText("没有匹配的模型。")).toBeInTheDocument();
	});

	it("「已选」开关只显示勾选的模型，并保留取消勾选的能力", async () => {
		mocks.discover.mockResolvedValue({
			models: [
				{ id: "gpt-4o", name: "GPT-4o" },
				{ id: "deepseek-v4-pro", name: "DeepSeek V4 Pro" },
				{ id: "claude-opus-4-8", name: "Claude Opus 4.8" },
			],
		});
		render(<AggregateProviderDialog existing={[]} onClose={vi.fn()} onSaved={vi.fn()} />);
		fireEvent.change(screen.getByLabelText("API Base URL"), {
			target: { value: "https://relay.example.com/v1" },
		});
		fireEvent.click(screen.getByRole("button", { name: "获取模型列表" }));
		await screen.findByText(/发现 3 个可用模型/);

		fireEvent.click(screen.getByRole("button", { name: "已选 3" }));
		expect(screen.getByRole("button", { name: "已选 3" })).toHaveAttribute("aria-pressed", "true");
		expect(screen.getByText("Claude Opus 4.8")).toBeInTheDocument();

		// 在「已选」视图里取消一个，它应当立刻从列表消失，计数同步减少。
		fireEvent.click(screen.getByRole("checkbox", { name: /GPT-4o/ }));
		expect(screen.queryByText("GPT-4o")).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: "已选 2" })).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: "已选 2" }));
		expect(screen.getByText("GPT-4o")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "已选 2" })).toHaveAttribute("aria-pressed", "false");
	});
});
