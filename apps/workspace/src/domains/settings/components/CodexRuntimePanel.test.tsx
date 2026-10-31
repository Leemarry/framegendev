import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CodexAccessPanel } from "./CodexAccessPanel";
import {
	getCodexRuntime,
	saveCodexRuntime,
	type CodexRuntimeStatus,
} from "@/domains/settings/api/settings";

vi.mock("@/domains/settings/api/settings", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/domains/settings/api/settings")>()),
	getCodexRuntime: vi.fn(),
	saveCodexRuntime: vi.fn(),
}));
vi.mock("./ManagedCodexAccessPanel", () => ({
	ManagedCodexAccessPanel: () => <div>独立登录和中转管理</div>,
}));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
const status: CodexRuntimeStatus = {
	settings: { mode: "local" },
	state: "ok",
	stage: "ready",
	detail: "协议连接正常；模型调用未验证。",
	executable: "C:/Program Files/Codex/codex.exe",
	home: "C:/Users/test/.codex",
	version: "codex-cli 0.166.0",
	model: "custom-model",
	modelVerified: false,
};
const mount = (cached = false) =>
	render(
		<SWRConfig
			value={{
				provider: () => new Map(),
				dedupingInterval: 0,
				shouldRetryOnError: false,
				...(cached ? { fallback: { "/settings/codex-runtime": status } } : {}),
			}}
		>
			<CodexAccessPanel />
		</SWRConfig>,
	);
beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(getCodexRuntime).mockResolvedValue(status);
	vi.mocked(saveCodexRuntime).mockResolvedValue({ mode: "managed" });
});
afterEach(cleanup);
describe("native Codex runtime settings", () => {
	it("hides cached success while rechecking and preserves unsaved settings", async () => {
		mount();
		await screen.findByText("custom-model");
		fireEvent.click(screen.getByText("高级设置"));
		fireEvent.change(screen.getByLabelText("Codex 程序路径（可选）"), {
			target: { value: "D:/new/codex.exe" },
		});
		let resolve!: (value: CodexRuntimeStatus) => void;
		vi.mocked(getCodexRuntime).mockReturnValue(
			new Promise((done) => {
				resolve = done;
			}),
		);
		fireEvent.click(screen.getByText("重新检测"));
		expect(await screen.findByText("正在重新检测，连接状态未知…")).toBeTruthy();
		expect(screen.queryByText(status.detail)).toBeNull();
		resolve({ ...status, settings: { ...status.settings } });
		await screen.findByText(status.detail);
		expect(screen.getByLabelText("Codex 程序路径（可选）")).toHaveValue("D:/new/codex.exe");
	});
	it("shows the native executable and keeps managed login out of the local flow", async () => {
		mount();
		expect(await screen.findByText("custom-model")).toBeTruthy();
		expect(screen.getByText(status.executable!)).toBeTruthy();
		expect(screen.getByText(status.home!)).toBeTruthy();
		expect(screen.queryByText("独立登录和中转管理")).toBeNull();
		expect(saveCodexRuntime).not.toHaveBeenCalled();
	});
	it("enables managed configuration only after explicitly saving its mode", async () => {
		mount();
		await screen.findByText("custom-model");
		fireEvent.click(screen.getByText("高级设置"));
		fireEvent.change(screen.getByLabelText("配置来源"), { target: { value: "managed" } });
		expect(screen.queryByText("独立登录和中转管理")).toBeNull();
		vi.mocked(getCodexRuntime).mockResolvedValue({ ...status, settings: { mode: "managed" } });
		fireEvent.click(screen.getByText("保存运行来源"));
		await waitFor(() => expect(saveCodexRuntime).toHaveBeenCalledWith({ mode: "managed" }));
		expect(await screen.findByText("独立登录和中转管理")).toBeTruthy();
	});
	it("does not report a cached successful connection after the backend fails", async () => {
		vi.mocked(getCodexRuntime).mockRejectedValue(new Error("服务连接失败"));
		mount(true);
		expect(await screen.findByRole("alert")).toHaveTextContent("服务连接失败");
		expect(screen.getByText("连接状态未知")).toBeTruthy();
		expect(screen.queryByText(status.executable!)).toBeNull();
	});
	it("shows program discovery failures without requiring an official login", async () => {
		vi.mocked(getCodexRuntime).mockResolvedValue({
			...status,
			state: "error",
			stage: "resolve",
			detail: "找不到本机 Codex 程序",
			executable: undefined,
		});
		mount();
		expect(await screen.findByRole("alert")).toHaveTextContent("找不到本机 Codex 程序");
		expect(screen.queryByText("独立登录和中转管理")).toBeNull();
	});
});
