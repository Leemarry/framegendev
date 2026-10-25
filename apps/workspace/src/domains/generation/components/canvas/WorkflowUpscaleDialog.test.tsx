import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkflowUpscaleDialog } from "./WorkflowUpscaleDialog";

const api = vi.hoisted(() => ({
	health: vi.fn(),
	start: vi.fn(),
	job: vi.fn(),
	cancel: vi.fn(),
	upload: vi.fn(),
}));

vi.mock("@/domains/generation/api/upscale", () => ({
	getUpscaleHealth: api.health,
	startUpscale: api.start,
	getUpscaleJob: api.job,
	cancelUpscale: api.cancel,
}));

vi.mock("@/domains/workspace/api/media", () => ({
	uploadMediaAsset: api.upload,
}));

const ready = {
	enabled: true,
	reachable: true,
	provider: "local",
	model: "flashvsr",
	dtype: "fp8",
	device: "cuda:0",
};

const mount = (
	kind: "image" | "video" = "video",
	options: {
		defaults?: { scale: 2 | 4; dtype?: "fp8" | "bf16" };
		onRemember?: (config: { scale: 2 | 4; dtype?: "fp8" | "bf16" }) => void;
	} = {},
) => {
	const onAssets = vi.fn();
	const onClose = vi.fn();
	render(
		<WorkflowUpscaleDialog
			projectId="project-a"
			assetId="asset-1"
			src="/media/clip.mp4"
			label="开场"
			kind={kind}
			defaults={options.defaults}
			onRemember={options.onRemember}
			onAssets={onAssets}
			onClose={onClose}
		/>,
	);
	return { onAssets, onClose };
};

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe("超分弹窗", () => {
	it("展示了服务状态，并默认 2 倍 / FP8", async () => {
		api.health.mockResolvedValue(ready);
		mount();
		await waitFor(() => expect(screen.getByText(/flashvsr/)).toBeTruthy());
		expect((screen.getByLabelText("放大倍数") as HTMLSelectElement).value).toBe("2");
		expect((screen.getByLabelText("精度") as HTMLSelectElement).value).toBe("fp8");
	});

	it("图片不显示精度选项", async () => {
		api.health.mockResolvedValue(ready);
		mount("image");
		await waitFor(() => expect(screen.getByText(/flashvsr/)).toBeTruthy());
		expect(screen.queryByLabelText("精度")).toBeNull();
	});

	it("服务不可达时禁用开始按钮", async () => {
		api.health.mockResolvedValue({ ...ready, reachable: false, message: "连接失败" });
		mount();
		await waitFor(() => expect(screen.getByText("连接失败")).toBeTruthy());
		expect(screen.getByRole("button", { name: "开始超分" })).toHaveProperty("disabled", true);
	});

	it("成功后把结果素材交给画布并关闭", async () => {
		api.health.mockResolvedValue(ready);
		api.start.mockResolvedValue({ id: "job-1", status: "queued", progress: 0 });
		api.job.mockResolvedValue({
			id: "job-1",
			status: "succeeded",
			progress: 1,
			assetId: "asset-out",
			asset: { id: "asset-out", kind: "video", filename: "clip-upscale-2x.mp4" },
		});
		const { onAssets, onClose } = mount();
		await waitFor(() => expect(screen.getByText(/flashvsr/)).toBeTruthy());
		fireEvent.click(screen.getByRole("button", { name: "开始超分" }));
		await waitFor(() => expect(onAssets).toHaveBeenCalledTimes(1), { timeout: 5000 });
		expect(onAssets.mock.calls[0][0][0].id).toBe("asset-out");
		expect(onClose).toHaveBeenCalled();
		expect(api.start).toHaveBeenCalledWith("project-a", "asset-1", { scale: 2, dtype: "fp8" });
	});

	it("没有素材 ID 时先把源文件入库，再提交超分", async () => {
		api.health.mockResolvedValue(ready);
		api.upload.mockResolvedValue({ id: "asset-uploaded" });
		api.start.mockResolvedValue({ id: "job-1", status: "queued", progress: 0 });
		api.job.mockResolvedValue({ id: "job-1", status: "running", progress: 0.4 });
		const blob = new Blob(["clip"], { type: "video/mp4" });
		const original = globalThis.fetch;
		globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, blob: async () => blob });
		const onAssets = vi.fn();
		render(
			<WorkflowUpscaleDialog
				projectId="project-a"
				src="/media/clip.mp4"
				label="开场"
				kind="video"
				onAssets={onAssets}
				onClose={vi.fn()}
			/>,
		);
		await waitFor(() => expect(screen.getByText(/flashvsr/)).toBeTruthy());
		fireEvent.click(screen.getByRole("button", { name: "开始超分" }));
		await waitFor(() => expect(api.start).toHaveBeenCalled());
		expect(api.upload).toHaveBeenCalledTimes(1);
		expect(api.start).toHaveBeenCalledWith("project-a", "asset-uploaded", {
			scale: 2,
			dtype: "fp8",
		});
		globalThis.fetch = original;
	});

	it("失败时保留弹窗并显示原因", async () => {
		api.health.mockResolvedValue(ready);
		api.start.mockRejectedValue({ message: "超分服务请求失败" });
		mount();
		await waitFor(() => expect(screen.getByText(/flashvsr/)).toBeTruthy());
		fireEvent.click(screen.getByRole("button", { name: "开始超分" }));
		await waitFor(() => expect(screen.getByText("超分服务请求失败")).toBeTruthy());
	});

	it("用节点记住的参数作为默认值", async () => {
		api.health.mockResolvedValue(ready);
		mount("video", { defaults: { scale: 4, dtype: "bf16" }, onRemember: vi.fn() });
		await waitFor(() => expect(screen.getByText(/flashvsr/)).toBeTruthy());
		expect((screen.getByLabelText("放大倍数") as HTMLSelectElement).value).toBe("4");
		expect((screen.getByLabelText("精度") as HTMLSelectElement).value).toBe("bf16");
	});

	it("勾选记住后把本次参数写回节点", async () => {
		api.health.mockResolvedValue(ready);
		api.start.mockResolvedValue({ id: "job-1", status: "queued", progress: 0 });
		api.job.mockResolvedValue({ id: "job-1", status: "running", progress: 0.2 });
		const onRemember = vi.fn();
		mount("video", { onRemember });
		await waitFor(() => expect(screen.getByText(/flashvsr/)).toBeTruthy());
		fireEvent.change(screen.getByLabelText("放大倍数"), { target: { value: "4" } });
		fireEvent.click(screen.getByLabelText("记住这组参数，下次这个节点默认用它"));
		fireEvent.click(screen.getByRole("button", { name: "开始超分" }));
		await waitFor(() => expect(onRemember).toHaveBeenCalledWith({ scale: 4, dtype: "fp8" }));
	});

	it("不勾记住时不写回节点", async () => {
		api.health.mockResolvedValue(ready);
		api.start.mockResolvedValue({ id: "job-1", status: "queued", progress: 0 });
		api.job.mockResolvedValue({ id: "job-1", status: "running", progress: 0.2 });
		const onRemember = vi.fn();
		mount("image", { onRemember });
		await waitFor(() => expect(screen.getByText(/flashvsr/)).toBeTruthy());
		fireEvent.click(screen.getByRole("button", { name: "开始超分" }));
		await waitFor(() => expect(api.start).toHaveBeenCalled());
		expect(onRemember).not.toHaveBeenCalled();
	});
});
