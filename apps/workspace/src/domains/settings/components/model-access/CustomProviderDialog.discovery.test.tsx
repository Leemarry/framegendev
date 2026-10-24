import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import useSWR, { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomProvidersSection } from "./CustomProvidersSection";
import { customProvidersKey, type CustomProvider } from "../../api/custom-providers";

// 自定义供应商弹窗的候选列表行为：搜索过滤 + 重新获取清空勾选。
// 背景见 docs/dev/custom-provider-video-import.md。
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
vi.mock("@/domains/agent/api/agent", () => ({
	isAgentRuntimeConfigKey: "agent-runtime",
}));
vi.mock("@/domains/generation/api/generation", () => ({
	generationModelsKey: "generation-models",
}));
vi.mock("../../api/settings", () => ({ generationProvidersKey: "generation-providers" }));

/** 直接给 SWR 缓存塞数据，避免依赖真实请求。 */
function Seed({ providers }: { providers: CustomProvider[] }) {
	useSWR(customProvidersKey, async () => ({ providers }));
	return null;
}

const renderSection = () =>
	render(
		<SWRConfig value={{ provider: () => new Map(), fallback: {} }}>
			<CustomProvidersSection
				mode="custom"
				title="自定义供应商"
				description="测试区块"
				testid="custom-section"
				addLabel="添加自定义供应商"
			/>
			<Seed providers={[]} />
		</SWRConfig>,
	);

// 打开自定义供应商弹窗并填好可发起发现请求的最小信息。
const openDialog = async () => {
	renderSection();
	fireEvent.click(await screen.findByRole("button", { name: "添加自定义供应商" }));
	fireEvent.change(await screen.findByLabelText("API Base URL"), {
		target: { value: "https://relay.example.com/v1" },
	});
};

describe("custom provider dialog", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});
	afterEach(cleanup);

	it("搜索框按名称或 ID 过滤候选模型", async () => {
		mocks.discover.mockResolvedValue({
			models: [
				{ id: "kling-v3", name: "Kling V3", kind: "video" },
				{ id: "gpt-image-2", name: "GPT Image 2", kind: "image" },
				{ id: "gpt-5.4", name: "GPT-5.4", kind: "text" },
			],
		});
		await openDialog();
		fireEvent.click(screen.getByRole("button", { name: "获取模型列表" }));
		expect(await screen.findByText(/已获取 3 个候选模型/)).toBeInTheDocument();

		// 上游把视频模型标成 chat 时，kind 来自发现接口的推断，列表里要能看见。
		expect(screen.getByText(/Kling V3 · 视频/)).toBeInTheDocument();

		fireEvent.change(screen.getByLabelText("搜索候选模型"), { target: { value: "kling" } });
		expect(screen.getByText(/Kling V3 · 视频/)).toBeInTheDocument();
		expect(screen.queryByText(/GPT Image 2/)).not.toBeInTheDocument();
		expect(screen.queryByText(/GPT-5.4/)).not.toBeInTheDocument();
	});
});
