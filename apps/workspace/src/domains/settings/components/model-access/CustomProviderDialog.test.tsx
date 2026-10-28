import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomProviderDialog } from "./CustomProviderDialog";
import { emptyCustomModel, type CustomProvider } from "../../api/custom-providers";
const api = vi.hoisted(() => ({ save: vi.fn(), validate: vi.fn(), template: vi.fn() }));
vi.mock("../../api/custom-providers", async (original) => ({
	...(await original<typeof import("../../api/custom-providers")>()),
	saveCustomProvider: api.save,
	validateCustomProvider: api.validate,
	getCustomProviderTemplate: api.template,
}));
const provider: CustomProvider = {
	definition: {
		schemaVersion: 2,
		id: "relay",
		name: "Relay",
		baseURL: "https://relay.example/v1",
		enabled: true,
		models: [{ ...emptyCustomModel(), id: "text", name: "Text" }],
		metadata: { privateField: { version: 7 } },
	},
	revision: "rev1",
	configured: true,
	tests: [],
};
const paste = (value: unknown) => {
	fireEvent.change(screen.getByLabelText("配置 JSON"), {
		target: { value: JSON.stringify(value) },
	});
	fireEvent.click(screen.getByRole("button", { name: "校验配置" }));
};
beforeEach(() => {
	vi.clearAllMocks();
	api.validate.mockResolvedValue(provider.definition);
	api.save.mockResolvedValue(provider);
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});
describe("provider import", () => {
	it("shows the isolated script permissions before saving a scripted model", async () => {
		const scripted = {
			...provider.definition,
			models: [
				{
					...emptyCustomModel("openai-video"),
					id: "clip",
					name: "Clip",
					protocol: "scripted-http-v1",
					script: { version: 1, source: "function submit() {}" },
				},
			],
		};
		api.validate.mockResolvedValue(scripted);
		render(<CustomProviderDialog existing={[]} onClose={vi.fn()} onSaved={vi.fn()} />);
		paste(scripted);
		expect(await screen.findByTestId("provider-import-summary")).toHaveTextContent(
			"脚本仅转换协议",
		);
		expect(screen.getByTestId("provider-import-summary")).toHaveTextContent("不接触密钥");
	});
	it("rejects invalid JSON and keeps saving disabled", () => {
		render(<CustomProviderDialog existing={[]} onClose={vi.fn()} onSaved={vi.fn()} />);
		fireEvent.change(screen.getByLabelText("配置 JSON"), { target: { value: "{broken" } });
		fireEvent.click(screen.getByRole("button", { name: "校验配置" }));
		expect(screen.getByRole("alert")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
		expect(api.save).not.toHaveBeenCalled();
	});
	it("retains source and surfaces validation failure without saving", async () => {
		api.validate.mockRejectedValue(new Error("model is invalid"));
		render(<CustomProviderDialog existing={[]} onClose={vi.fn()} onSaved={vi.fn()} />);
		paste(provider.definition);
		expect(await screen.findByRole("alert")).toHaveTextContent("model is invalid");
		expect(screen.getByLabelText("配置 JSON")).toHaveValue(JSON.stringify(provider.definition));
		expect(api.save).not.toHaveBeenCalled();
	});
	it("downloads the backend template rather than inventing a frontend definition", async () => {
		api.template.mockResolvedValue({ ...provider.definition, metadata: { future: true } });
		const createURL = vi.fn<(blob: Blob) => string>().mockReturnValue("blob:template");
		vi.stubGlobal(
			"URL",
			Object.assign(URL, { createObjectURL: createURL, revokeObjectURL: vi.fn() }),
		);
		const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
		render(<CustomProviderDialog existing={[]} onClose={vi.fn()} onSaved={vi.fn()} />);
		fireEvent.click(screen.getByRole("button", { name: "下载模板" }));
		await waitFor(() => expect(click).toHaveBeenCalled());
		expect(createURL.mock.calls[0]?.[0]).toBeInstanceOf(Blob);
	});
	it("requires acknowledgement before replacing an existing provider and carries its revision", async () => {
		render(<CustomProviderDialog existing={[provider]} onClose={vi.fn()} onSaved={vi.fn()} />);
		paste(provider.definition);
		await screen.findByTestId("provider-import-summary");
		expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
		fireEvent.click(screen.getByRole("checkbox", { name: /替换已有供应商/ }));
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() =>
			expect(api.save).toHaveBeenCalledWith(
				{ definition: provider.definition, revision: "rev1", apiKey: undefined },
				"relay",
			),
		);
	});
	it("ignores the export credential placeholder and preserves all definition fields", async () => {
		render(
			<CustomProviderDialog
				provider={provider}
				existing={[provider]}
				onClose={vi.fn()}
				onSaved={vi.fn()}
			/>,
		);
		paste({ ...provider.definition, apiKey: "${API_KEY}" });
		await screen.findByTestId("provider-import-summary");
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() =>
			expect(api.save).toHaveBeenCalledWith(
				{ definition: provider.definition, revision: "rev1", apiKey: undefined },
				"relay",
			),
		);
	});
	it("invalidates a validated draft after source changes", async () => {
		render(<CustomProviderDialog existing={[]} onClose={vi.fn()} onSaved={vi.fn()} />);
		paste(provider.definition);
		await screen.findByTestId("provider-import-summary");
		fireEvent.change(screen.getByLabelText("配置 JSON"), { target: { value: "{}" } });
		expect(screen.queryByTestId("provider-import-summary")).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
	});
	it("keeps a failed save open with the validated draft intact", async () => {
		api.save.mockRejectedValue(new Error("revision conflict"));
		const onClose = vi.fn();
		render(
			<CustomProviderDialog
				provider={provider}
				existing={[provider]}
				onClose={onClose}
				onSaved={vi.fn()}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		expect(await screen.findByRole("alert")).toHaveTextContent("revision conflict");
		expect(screen.getByTestId("provider-import-summary")).toBeInTheDocument();
		expect(onClose).not.toHaveBeenCalled();
	});
});
