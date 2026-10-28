import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AggregateProviderDialog } from "./AggregateProviderDialog";
import { emptyCustomModel, type CustomProvider } from "../../api/custom-providers";
const mocks = vi.hoisted(() => ({ discover: vi.fn(), save: vi.fn() }));
vi.mock("../../api/custom-providers", async (original) => ({
	...(await original<typeof import("../../api/custom-providers")>()),
	discoverCustomModels: mocks.discover,
	saveCustomProvider: mocks.save,
}));
const text = { ...emptyCustomModel(), id: "gpt", name: "Text Model" };
const image = { ...emptyCustomModel("openai-images"), id: "image", name: "Image Model" };
const vision = {
	...emptyCustomModel(),
	id: "vision",
	name: "Vision Model",
	capabilities: { input: ["text", "image"], output: ["text"] },
};
const video = { ...emptyCustomModel("openai-video"), id: "opaque", name: "Video Model" };
const audio = { ...emptyCustomModel("openai-audio"), id: "sound", name: "Audio Model" };
const open = () => {
	render(<AggregateProviderDialog existing={[]} onClose={vi.fn()} onSaved={vi.fn()} />);
	fireEvent.change(screen.getByLabelText("API Base URL"), {
		target: { value: "https://relay.example/v1" },
	});
	fireEvent.click(screen.getByRole("button", { name: "获取模型列表" }));
};
const openModalityFilter = () => {
	fireEvent.pointerDown(screen.getByRole("combobox", { name: "按模型能力筛选" }), {
		button: 0,
		ctrlKey: false,
		pageX: 0,
		pageY: 0,
		pointerId: 1,
		pointerType: "mouse",
	});
};
const selectModality = async (option: string) => {
	openModalityFilter();
	fireEvent.click(await screen.findByRole("option", { name: option }));
};
const ensurePointerCaptureMocks = () => {
	const pointerCaptureMethods = {
		hasPointerCapture: () => false,
		releasePointerCapture: () => undefined,
		scrollIntoView: () => undefined,
		setPointerCapture: () => undefined,
	};
	for (const [methodName, implementation] of Object.entries(pointerCaptureMethods)) {
		if (methodName in HTMLElement.prototype) continue;
		Object.defineProperty(HTMLElement.prototype, methodName, {
			configurable: true,
			value: implementation,
		});
	}
};
beforeEach(() => {
	ensurePointerCaptureMocks();
	vi.clearAllMocks();
	mocks.discover.mockResolvedValue({ models: [text, image, vision, video, audio] });
});
afterEach(cleanup);
describe("automatic model discovery", () => {
	it("saves the verified API root when the user entered only a domain", async () => {
		mocks.discover.mockResolvedValue({
			models: [video],
			baseURL: "https://relay.example/v1",
		});
		render(<AggregateProviderDialog existing={[]} onClose={vi.fn()} onSaved={vi.fn()} />);
		fireEvent.change(screen.getByLabelText("API Base URL"), {
			target: { value: "https://relay.example" },
		});
		fireEvent.click(screen.getByRole("button", { name: "获取模型列表" }));
		fireEvent.click(await screen.findByRole("checkbox", { name: /Video Model/ }));
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() => expect(mocks.save).toHaveBeenCalled());
		expect(mocks.save.mock.calls[0][0].definition.baseURL).toBe("https://relay.example/v1");
	});
	it("searches server models by name or ID without removing audio models", async () => {
		open();
		await screen.findByRole("checkbox", { name: /Audio Model/ });
		fireEvent.change(screen.getByLabelText("搜索模型"), { target: { value: "OPAQUE" } });
		expect(screen.getByRole("checkbox", { name: /Video Model/ })).toBeInTheDocument();
		expect(screen.queryByRole("checkbox", { name: /Text Model/ })).not.toBeInTheDocument();
	});
	it("offers all modality filters before the search box", async () => {
		open();
		await screen.findByRole("checkbox", { name: /Audio Model/ });
		openModalityFilter();
		expect((await screen.findAllByRole("option")).map((option) => option.textContent)).toEqual([
			"全部",
			"图片",
			"文本",
			"视频",
			"其他",
		]);
	});
	it("filters models by either input or output modality", async () => {
		open();
		await screen.findByRole("checkbox", { name: /Image Model/ });
		await selectModality("图片");
		expect(screen.getByRole("checkbox", { name: /Image Model/ })).toBeInTheDocument();
		expect(screen.getByRole("checkbox", { name: /Vision Model/ })).toBeInTheDocument();
		expect(screen.queryByRole("checkbox", { name: /Text Model/ })).not.toBeInTheDocument();
		expect(screen.queryByRole("checkbox", { name: /Video Model/ })).not.toBeInTheDocument();
		expect(screen.queryByRole("checkbox", { name: /Audio Model/ })).not.toBeInTheDocument();
	});
	it("puts audio models under the other filter", async () => {
		open();
		await screen.findByRole("checkbox", { name: /Audio Model/ });
		await selectModality("其他");
		expect(screen.getByRole("checkbox", { name: /Audio Model/ })).toBeInTheDocument();
		expect(screen.queryByRole("checkbox", { name: /Image Model/ })).not.toBeInTheDocument();
		expect(screen.queryByRole("checkbox", { name: /Text Model/ })).not.toBeInTheDocument();
	});
	it("selects only visible results on explicit bulk selection", async () => {
		open();
		await screen.findByRole("checkbox", { name: /Audio Model/ });
		fireEvent.change(screen.getByLabelText("搜索模型"), { target: { value: "opaque" } });
		fireEvent.click(screen.getByRole("button", { name: "全选筛出的" }));
		fireEvent.change(screen.getByLabelText("搜索模型"), { target: { value: "" } });
		expect(screen.getByRole("checkbox", { name: /Video Model/ })).toBeChecked();
		expect(screen.getByRole("checkbox", { name: /Text Model/ })).not.toBeChecked();
	});
	it("refresh retains deliberate selections and never selects new models", async () => {
		mocks.discover
			.mockResolvedValueOnce({ models: [text, video] })
			.mockResolvedValueOnce({ models: [text, audio] });
		open();
		fireEvent.click(await screen.findByRole("checkbox", { name: /Video Model/ }));
		fireEvent.click(screen.getByRole("button", { name: "重新获取模型列表" }));
		expect(await screen.findByRole("checkbox", { name: /Audio Model/ })).not.toBeChecked();
		expect(screen.getByRole("checkbox", { name: /Video Model/ })).toBeChecked();
	});
	it("refreshes a saved video model capability without adding unselected models", async () => {
		const prior = {
			...video,
			protocolGroup: "video",
			routeId: "existing-route",
			capabilities: { input: [], output: ["video"], params: {} },
		};
		const provider: CustomProvider = {
			definition: {
				schemaVersion: 2,
				id: "relay",
				name: "Relay",
				baseURL: "https://relay.example/v1",
				enabled: true,
				models: [prior],
			},
			revision: "saved-revision",
			configured: true,
			tests: [],
		};
		mocks.discover.mockResolvedValue({
			models: [
				{
					...prior,
					metadata: { discoveryDetail: { id: prior.id } },
					capabilities: { input: ["image"], output: ["video"], params: { maxReferenceImages: 9 } },
					requestOverride: { submitPath: "/videos/generations" },
				},
				audio,
			],
		});
		render(
			<AggregateProviderDialog
				provider={provider}
				existing={[provider]}
				onClose={vi.fn()}
				onSaved={vi.fn()}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "重新获取模型列表" }));
		expect(await screen.findByRole("checkbox", { name: /Audio Model/ })).not.toBeChecked();
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() => expect(mocks.save).toHaveBeenCalled());
		const savedModels = mocks.save.mock.calls[0][0].definition.models;
		expect(savedModels).toHaveLength(1);
		expect(savedModels[0]).toMatchObject({
			id: prior.id,
			routeId: "existing-route",
			capabilities: { input: ["image"], params: { maxReferenceImages: 9 } },
			requestOverride: { submitPath: "/videos/generations" },
		});
	});
	it("repairs capabilities saved by a legacy image model migration", async () => {
		const prior = {
			...image,
			protocolGroup: "image",
			routeId: "existing-route",
			editing: false,
			maxReferenceImages: 0,
			capabilities: {
				input: ["text"],
				operations: ["generate"],
				output: ["image"],
				params: { maxReferenceImages: 0 },
			},
		};
		const provider: CustomProvider = {
			definition: {
				schemaVersion: 2,
				legacySchemaVersion: 1,
				id: "relay",
				name: "Relay",
				baseURL: "https://relay.example/v1",
				enabled: true,
				models: [prior],
			},
			revision: "saved-revision",
			configured: true,
			tests: [],
		};
		mocks.discover.mockResolvedValue({
			models: [
				{
					...prior,
					editing: true,
					maxReferenceImages: 16,
					capabilities: { output: ["image"], params: { maxReferenceImages: 16 } },
				},
			],
		});
		render(
			<AggregateProviderDialog
				provider={provider}
				existing={[provider]}
				onClose={vi.fn()}
				onSaved={vi.fn()}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "重新获取模型列表" }));
		fireEvent.click(await screen.findByRole("button", { name: "保存" }));
		await waitFor(() => expect(mocks.save).toHaveBeenCalled());
		expect(mocks.save.mock.calls[0][0].definition.models[0]).toMatchObject({
			editing: true,
			maxReferenceImages: 16,
			capabilities: { params: { maxReferenceImages: 16 } },
		});
	});
	it("exposes discovery errors without enabling an empty save", async () => {
		mocks.discover.mockRejectedValue(new Error("upstream unavailable"));
		open();
		expect(await screen.findByRole("alert")).toHaveTextContent("upstream unavailable");
		expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
		await waitFor(() => expect(screen.getByRole("button", { name: "获取模型列表" })).toBeEnabled());
	});
	it("keeps a hostname identity when optional details stay closed", async () => {
		open();
		const details = screen.getByText("名称与 ID（可选）").closest("details");
		expect(details).not.toHaveAttribute("open");
		fireEvent.click(await screen.findByRole("checkbox", { name: /Video Model/ }));
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() => expect(mocks.save).toHaveBeenCalled());
		expect(mocks.save.mock.calls[0][0].definition).toMatchObject({
			id: "relay-example",
			name: "relay.example",
		});
	});
	it("allows a custom name and ID inside the folded details", async () => {
		open();
		fireEvent.click(screen.getByText("名称与 ID（可选）"));
		fireEvent.change(screen.getByLabelText("供应商名称"), { target: { value: "我的视频中转" } });
		fireEvent.change(screen.getByLabelText("供应商 ID"), { target: { value: "my-video-relay" } });
		fireEvent.click(await screen.findByRole("checkbox", { name: /Video Model/ }));
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() => expect(mocks.save).toHaveBeenCalled());
		expect(mocks.save.mock.calls[0][0].definition).toMatchObject({
			id: "my-video-relay",
			name: "我的视频中转",
		});
	});
});
