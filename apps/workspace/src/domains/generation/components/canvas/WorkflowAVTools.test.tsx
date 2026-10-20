import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkflowAVTools } from "./WorkflowAVTools";

const api = vi.hoisted(() => ({ post: vi.fn(), upload: vi.fn() }));
vi.mock("@/shared/lib/http", () => ({ default: { post: api.post } }));
vi.mock("@/domains/workspace/api/media", () => ({ uploadMediaAsset: api.upload }));

/** jsdom 不会真的解码视频，直接把时长塞进 loadedmetadata 事件。 */
const mountTrim = () => {
	const onAssets = vi.fn();
	const onClose = vi.fn();
	render(
		<WorkflowAVTools
			action="trim"
			src="/media/opening.mp4"
			label="开场"
			projectId="project-a"
			onAssets={onAssets}
			onClose={onClose}
		/>,
	);
	const video = screen.getByLabelText("视频截取预览") as HTMLVideoElement;
	Object.defineProperty(video, "duration", { configurable: true, value: 10 });
	fireEvent.loadedMetadata(video);
	return { video, onAssets, onClose };
};

afterEach(() => {
	cleanup();
});

describe("截取片段面板", () => {
	it("没有多余的滑块，只靠时间轴边界和数字输入", () => {
		mountTrim();
		expect(document.querySelectorAll('input[type="range"]')).toHaveLength(0);
		expect(screen.getByText("拖动左右边界，选择保留的片段")).toBeTruthy();
	});

	it("第一个片段默认覆盖整片，并带自己的预览胶片", () => {
		mountTrim();
		expect(screen.getByRole("img", { name: "片段 0.00–10.00 秒预览" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "删除片段 1" })).toHaveProperty("disabled", true);
	});

	it("添加片段后每一行各有一条自己的胶片，默认区间不与上一段重复", () => {
		mountTrim();
		fireEvent.click(screen.getByRole("button", { name: /添加片段/ }));
		// 第一段覆盖整片，所以第二段默认退到最后四分之一（10 秒里的 7.50–10.00）。
		expect(screen.getByRole("img", { name: "片段 7.50–10.00 秒预览" })).toBeTruthy();
		expect(screen.getByRole("img", { name: "片段 0.00–10.00 秒预览" })).toBeTruthy();
		// 两段都有效才能点执行。
		expect(screen.getByRole("button", { name: "截取片段" })).toHaveProperty("disabled", false);
	});

	it("点某一行把该段设为当前片段，上方时间轴随之编辑它", () => {
		mountTrim();
		fireEvent.click(screen.getByRole("button", { name: /添加片段/ }));
		fireEvent.click(screen.getByRole("button", { name: "片段 1" }));
		expect(screen.getByRole("button", { name: "片段 1" }).getAttribute("aria-pressed")).toBe(
			"true",
		);
		fireEvent.click(screen.getByRole("button", { name: "片段 2" }));
		expect(screen.getByRole("button", { name: "片段 2" }).getAttribute("aria-pressed")).toBe(
			"true",
		);
	});
});

describe("提取音轨 / 分离音视频", () => {
	const mountAction = (action: "extractAudio" | "separate" | "speed") => {
		const onAssets = vi.fn();
		const onClose = vi.fn();
		const view = render(
			<StrictMode>
				<WorkflowAVTools
					action={action}
					src="/media/opening.mp4"
					assetId="asset-1"
					label="开场"
					projectId="project-a"
					onAssets={onAssets}
					onClose={onClose}
				/>
			</StrictMode>,
		);
		return { onAssets, onClose, ...view };
	};

	afterEach(() => {
		api.post.mockReset();
	});

	it("点开即开始处理，没有确认步骤也没有视频预览", async () => {
		api.post.mockResolvedValue({
			data: { id: "audio-1", kind: "audio", url: "/media/a.m4a", filename: "a.m4a" },
		});
		mountAction("extractAudio");
		expect(document.querySelector("video")).toBeNull();
		expect(screen.getByText("提取音轨并生成音频节点，保留原视频。")).toBeTruthy();
		// 没有点任何按钮，请求已经发出。
		await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
		expect(api.post.mock.calls[0][0]).toContain("/media-assets/asset-1/process");
		expect(api.post.mock.calls[0][1]).toMatchObject({ action: "extractAudio" });
		expect(api.post.mock.calls[0][2].signal.aborted).toBe(false);
	});

	it("分离音视频一次产出音频与静音视频两个结果，命名沿用官方格式", async () => {
		api.post
			.mockResolvedValueOnce({
				data: { id: "audio-1", kind: "audio", url: "/media/a.m4a", filename: "a.m4a" },
			})
			.mockResolvedValueOnce({
				data: { id: "video-1", kind: "video", url: "/media/v.mp4", filename: "v.mp4" },
			});
		const { onAssets, onClose } = mountAction("separate");
		await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
		expect(api.post.mock.calls.map((call) => call[1].action)).toEqual(["extractAudio", "mute"]);
		await waitFor(() => expect(onClose).toHaveBeenCalled());
		expect(onAssets.mock.calls[0][0].map((asset: { filename: string }) => asset.filename)).toEqual([
			"开场 · 静音视频",
			"开场 · 音轨",
		]);
	});

	it("服务端报错按原文案显示，不再出现 [object Object]", async () => {
		// 我们的 http 失败时抛出的是普通对象，不是 Error 实例。
		api.post.mockRejectedValue({ code: 400, message: "视频没有音轨" });
		mountAction("extractAudio");
		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toBe("视频没有音轨");
		expect(document.body.textContent).not.toContain("[object Object]");
	});

	it("失败后可重试，成功结果只插入一次", async () => {
		api.post.mockRejectedValueOnce({ message: "视频读取失败" }).mockResolvedValueOnce({
			data: { id: "audio-1", kind: "audio", url: "/media/a.m4a" },
		});
		const { onAssets, onClose } = mountAction("extractAudio");
		await screen.findByRole("alert");
		fireEvent.click(screen.getByRole("button", { name: "提取音轨" }));
		await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
		expect(api.post).toHaveBeenCalledTimes(2);
		expect(onAssets).toHaveBeenCalledTimes(1);
	});

	it("处理中禁止关闭和重复执行，取消不会显示失败或插入节点", async () => {
		api.post.mockImplementation(
			(_path, _body, { signal }: { signal: AbortSignal }) =>
				new Promise((_resolve, reject) =>
					signal.addEventListener("abort", () => reject(new Error("cancelled"))),
				),
		);
		const { onAssets, onClose } = mountAction("separate");
		await screen.findByRole("status");
		expect(screen.queryByRole("button", { name: "关闭弹窗" })).toBeNull();
		expect(screen.queryByRole("button", { name: "全屏" })).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "分离音视频" }));
		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
		expect(onClose).not.toHaveBeenCalled();
		fireEvent.click(screen.getByRole("button", { name: "取消处理" }));
		await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
		expect(api.post).toHaveBeenCalledTimes(1);
		expect(api.post.mock.calls[0][2].signal.aborted).toBe(true);
		expect(onAssets).not.toHaveBeenCalled();
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("卸载中止处理，迟到的结果不再插入画布", async () => {
		let finish!: (value: unknown) => void;
		api.post.mockImplementation(
			() =>
				new Promise((resolve) => {
					finish = resolve;
				}),
		);
		const { unmount, onAssets, onClose } = mountAction("extractAudio");
		await screen.findByRole("status");
		unmount();
		expect(api.post.mock.calls[0][2].signal.aborted).toBe(true);
		finish({ data: { id: "audio-1", kind: "audio" } });
		await Promise.resolve();
		expect(onAssets).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();
	});

	it("音频变速等待用户选择倍率后再执行", async () => {
		api.post.mockResolvedValue({ data: { id: "audio-1", kind: "audio" } });
		mountAction("speed");
		expect(api.post).not.toHaveBeenCalled();
		fireEvent.change(screen.getByLabelText("音频速度"), { target: { value: "1.5" } });
		fireEvent.click(screen.getByRole("button", { name: "保持音高变速" }));
		await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
		expect(api.post.mock.calls[0][1]).toMatchObject({ action: "speed", speed: 1.5 });
	});
});
