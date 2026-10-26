import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CanvasNodesPanel } from "./CanvasNodesPanel";
import { useCanvasCapabilitySettings } from "@/domains/generation/lib/canvas-capability-settings";

const settingsAPI = vi.hoisted(() => ({
	getCanvasNodeSettings: vi.fn(),
	saveCanvasNodeSettings: vi.fn(),
}));

vi.mock("@/domains/settings/api/settings", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/domains/settings/api/settings")>();
	return { ...actual, ...settingsAPI };
});

vi.mock("@/hooks/useToast", () => ({
	useToast: () => ({ error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() }),
}));

const renderPanel = () =>
	render(
		<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
			<MemoryRouter>
				<CanvasNodesPanel />
			</MemoryRouter>
		</SWRConfig>,
	);

describe("CanvasNodesPanel", () => {
	// 这个用例文件里每条都要重挂组件，上一条的 DOM 留着会让同一 aria-label 命中多个开关。
	afterEach(() => cleanup());

	beforeEach(() => {
		// 每个用例自己决定服务端返回什么：不清实现会让上一个用例的返回值漏进来。
		settingsAPI.getCanvasNodeSettings.mockReset();
		settingsAPI.saveCanvasNodeSettings.mockReset();
		useCanvasCapabilitySettings.setState({ disabled: [], hydrated: true, error: undefined });
		settingsAPI.getCanvasNodeSettings.mockResolvedValue({ disabled: [] });
		settingsAPI.saveCanvasNodeSettings.mockImplementation(async (disabled: string[]) => ({
			disabled,
		}));
	});

	it("列出画布能力并允许关闭超分", async () => {
		renderPanel();

		expect(await screen.findByText("超分")).toBeInTheDocument();
		fireEvent.click(screen.getByLabelText("超分 已启用"));

		await waitFor(() =>
			expect(settingsAPI.saveCanvasNodeSettings).toHaveBeenCalledWith(["upscale"]),
		);
		// 关掉之后画布立刻拿得到新状态，不用刷新页面。
		await waitFor(() =>
			expect(useCanvasCapabilitySettings.getState().disabled).toEqual(["upscale"]),
		);
	});

	it("保存失败时不动本地状态，避免开关假装生效", async () => {
		settingsAPI.saveCanvasNodeSettings.mockRejectedValue(new Error("网络错误"));
		renderPanel();

		expect(await screen.findByText("超分")).toBeInTheDocument();
		fireEvent.click(screen.getByLabelText("超分 已启用"));

		await waitFor(() => expect(settingsAPI.saveCanvasNodeSettings).toHaveBeenCalled());
		expect(useCanvasCapabilitySettings.getState().disabled).toEqual([]);
	});

	it("服务端已禁用的能力显示为禁用状态", async () => {
		settingsAPI.getCanvasNodeSettings.mockResolvedValue({ disabled: ["upscale"] });
		renderPanel();

		// 状态直接取自服务端，不需要用户先点一次才同步。
		expect(await screen.findByLabelText("超分 已禁用")).toBeInTheDocument();
		expect(screen.getByLabelText("标记 已启用")).toBeInTheDocument();
	});
});
