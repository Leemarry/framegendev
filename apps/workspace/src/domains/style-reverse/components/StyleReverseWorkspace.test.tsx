import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StyleReverseWorkspace } from "./StyleReverseWorkspace";

const reverseStyleFromImage = vi.fn();
const saveReverseStylePreset = vi.fn();
const uploadMediaAsset = vi.fn();
const listPromptPresets = vi.fn();
const writeClipboardText = vi.fn();
const getGenerationModels = vi.fn();

vi.mock("@/domains/generation/api/generation", async () => {
	const actual = await vi.importActual<typeof import("@/domains/generation/api/generation")>(
		"@/domains/generation/api/generation",
	);
	return {
		...actual,
		getGenerationModels: (...args: unknown[]) => getGenerationModels(...args),
	};
});

vi.mock("../api/style-reverse", async () => {
	const actual =
		await vi.importActual<typeof import("../api/style-reverse")>("../api/style-reverse");
	return {
		...actual,
		reverseStyleFromImage: (...args: unknown[]) => reverseStyleFromImage(...args),
		saveReverseStylePreset: (...args: unknown[]) => saveReverseStylePreset(...args),
	};
});

vi.mock("@/domains/workspace/api/media", () => ({
	uploadMediaAsset: (...args: unknown[]) => uploadMediaAsset(...args),
}));

vi.mock("@/domains/generation/api/prompt-presets", async () => {
	const actual = await vi.importActual<typeof import("@/domains/generation/api/prompt-presets")>(
		"@/domains/generation/api/prompt-presets",
	);
	return {
		...actual,
		listPromptPresets: (...args: unknown[]) => listPromptPresets(...args),
	};
});

vi.mock("@/domains/settings/lib/system-prompt-templates", () => ({
	styleReverseTemplateId: "STYLE_REVERSE",
	useSystemPromptText: (_id: string, fallback: string) => fallback,
}));

vi.mock("@/shared/lib/clipboard", () => ({
	writeClipboardText: (...args: unknown[]) => writeClipboardText(...args),
}));

const reverseAnswer =
	'{"name":"日系赛璐珞动画","stylePrompt":"日式 2D 动画风格，赛璐珞平涂。","tags":["赛璐珞","平涂"],"negative":["厚涂笔触"],"confidence":0.82}';

// 只列能读图的路由：DeepSeek 文本不支持图片输入，不应该出现在下拉里。
const modelCatalog = {
	routes: [
		{
			id: "official.deepseek-v4-pro-text",
			kind: "text",
			label: "DeepSeek official",
			model: "deepseek-v4-pro",
			configured: true,
			visionCapable: false,
		},
		{
			id: "official.gpt-5.5-text",
			kind: "text",
			label: "OpenAI official",
			model: "gpt-5.5",
			configured: true,
			visionCapable: true,
		},
	],
};

const renderWorkspace = () =>
	// 每个用例用独立的 SWR 缓存：模型列表是全局 key，共享缓存会让上一条用例的
	// 路由残留到下一条，测「没有视觉模型」时就会读到假数据。
	// 页面自带「返回创作」入口，所以必须在 Router 里渲染。
	render(
		<MemoryRouter>
			<SWRConfig value={{ provider: () => new Map() }}>
				<StyleReverseWorkspace />
			</SWRConfig>
		</MemoryRouter>,
	);

const uploadReference = async (container: HTMLElement) => {
	const input = container.querySelector('input[type="file"]');
	if (!input) throw new Error("file input missing");
	fireEvent.change(input, {
		target: { files: [new File(["pixels"], "ref.png", { type: "image/png" })] },
	});
	await screen.findByRole("img", { name: "ref.png" });
};

describe("StyleReverseWorkspace", () => {
	beforeEach(() => {
		uploadMediaAsset.mockResolvedValue({
			id: "asset-1",
			url: "/api/v1/media-assets/asset-1/file",
			filename: "ref.png",
			mimeType: "image/png",
		});
		reverseStyleFromImage.mockResolvedValue(reverseAnswer);
		saveReverseStylePreset.mockResolvedValue({
			id: "style-reverse-1",
			name: "日系赛璐珞动画",
			category: "style",
			prompt: "日式 2D 动画风格，赛璐珞平涂。",
			source: "user",
		});
		listPromptPresets.mockResolvedValue([]);
		writeClipboardText.mockResolvedValue(undefined);
		getGenerationModels.mockResolvedValue(modelCatalog);
	});

	afterEach(() => {
		cleanup();
		vi.clearAllMocks();
	});

	it("reverses the uploaded image into an editable style description", async () => {
		const { container } = renderWorkspace();
		await uploadReference(container);

		// 默认选中第一条能读图的路由，DeepSeek 那类纯文本模型不该被选中。
		await waitFor(() =>
			expect(screen.getByLabelText("读图模型")).toHaveValue("official.gpt-5.5-text"),
		);

		expect(screen.getByRole("button", { name: /反推风格/u })).toBeEnabled();
		fireEvent.click(screen.getByRole("button", { name: /反推风格/u }));

		const nameInput = await screen.findByLabelText("风格名");
		await waitFor(() => expect(nameInput).toHaveValue("日系赛璐珞动画"));
		expect(screen.getByLabelText("风格描述（可直接当优化基线）")).toHaveValue(
			"日式 2D 动画风格，赛璐珞平涂。",
		);
		expect(reverseStyleFromImage).toHaveBeenCalledWith(
			expect.objectContaining({
				imageUrls: ["/api/v1/media-assets/asset-1/file"],
				routeId: "official.gpt-5.5-text",
			}),
		);
	});

	it("sends every reference so the model can extract the shared style", async () => {
		uploadMediaAsset
			.mockResolvedValueOnce({
				id: "asset-1",
				url: "/api/v1/media-assets/asset-1/file",
				filename: "a.png",
				mimeType: "image/png",
			})
			.mockResolvedValueOnce({
				id: "asset-2",
				url: "/api/v1/media-assets/asset-2/file",
				filename: "b.png",
				mimeType: "image/png",
			});
		const { container } = renderWorkspace();

		fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
			target: {
				files: [
					new File(["pixels"], "a.png", { type: "image/png" }),
					new File(["pixels"], "b.png", { type: "image/png" }),
				],
			},
		});

		expect(await screen.findByText("参考图（2）")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: /反推风格/u }));
		await screen.findByLabelText("风格名");

		expect(reverseStyleFromImage).toHaveBeenCalledWith(
			expect.objectContaining({
				imageUrls: ["/api/v1/media-assets/asset-1/file", "/api/v1/media-assets/asset-2/file"],
			}),
		);
	});

	it("copies the style text and saves it as a style preset", async () => {
		const { container } = renderWorkspace();
		await uploadReference(container);
		fireEvent.click(screen.getByRole("button", { name: /反推风格/u }));
		await screen.findByLabelText("风格名");

		fireEvent.click(screen.getByRole("button", { name: /复制结果/u }));
		await waitFor(() =>
			expect(writeClipboardText).toHaveBeenCalledWith(
				"日式 2D 动画风格，赛璐珞平涂。\n避免：厚涂笔触。",
			),
		);

		fireEvent.click(screen.getByRole("button", { name: /存为风格条目/u }));
		await waitFor(() => expect(saveReverseStylePreset).toHaveBeenCalled());
		expect(saveReverseStylePreset).toHaveBeenCalledWith(
			expect.objectContaining({ name: "日系赛璐珞动画", negative: ["厚涂笔触"] }),
		);
		expect(await screen.findByText(/已存入风格分类/u)).toBeInTheDocument();
	});

	it("keeps the reverse button disabled without a reference image", () => {
		renderWorkspace();

		expect(screen.getByRole("button", { name: /反推风格/u })).toBeDisabled();
		expect(reverseStyleFromImage).not.toHaveBeenCalled();
	});

	it("explains why reverse is unavailable when no vision model is configured", async () => {
		getGenerationModels.mockResolvedValue({ routes: [modelCatalog.routes[0]] });
		const { container } = renderWorkspace();
		await uploadReference(container);

		expect(await screen.findByText(/当前没有支持图片输入的文本模型/u)).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /反推风格/u })).toBeDisabled();
		expect(reverseStyleFromImage).not.toHaveBeenCalled();
	});
});
