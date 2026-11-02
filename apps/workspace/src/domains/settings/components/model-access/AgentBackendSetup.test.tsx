import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SWRConfig } from "swr";
import { AgentBackendSetup } from "./AgentBackendSetup";

const mocks = vi.hoisted(() => ({
	get: vi.fn(),
	save: vi.fn(),
	browse: vi.fn(),
	directory: vi.fn(),
	open: vi.fn(),
	success: vi.fn(),
	error: vi.fn(),
	changed: vi.fn(),
}));
vi.mock("@/domains/agent/api/agent", () => ({
	agentBackendPathKey: (id: string) => `/paths/${id}`,
	getAgentBackendPath: mocks.get,
	saveAgentBackendPath: mocks.save,
}));
vi.mock("@/shared/desktop/actions", () => ({
	pickDesktopFile: mocks.browse,
	pickDesktopDirectory: mocks.directory,
	openExternalUrl: mocks.open,
}));
vi.mock("@/shared/desktop/runtime", () => ({ desktopRuntime: () => "electron" }));
vi.mock("@/hooks/useToast", () => ({
	useToast: () => ({ success: mocks.success, error: mocks.error }),
}));

beforeEach(() => {
	vi.resetAllMocks();
	mocks.get.mockResolvedValue({ path: "" });
	mocks.save.mockImplementation(async (_id: string, path: string) => ({ path }));
	mocks.changed.mockResolvedValue(undefined);
});
afterEach(cleanup);
const setup = () =>
	render(
		<SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
			<AgentBackendSetup
				backend={{
					id: "codebuddy",
					name: "CodeBuddy",
					command: "codebuddy --acp",
					pathConfigurable: true,
					guideUrl: "https://www.codebuddy.cn/docs/cli/installation",
				}}
				onChanged={mocks.changed}
			/>
		</SWRConfig>,
	);

it("selects a program with spaces, persists it, rechecks and restores discovery", async () => {
	setup();
	const input = screen.getByLabelText("CodeBuddy 程序路径");
	await waitFor(() => expect(input).not.toBeDisabled());
	mocks.browse.mockResolvedValue("D:\\Agent Tools\\codebuddy.exe");
	fireEvent.click(screen.getByText("选择文件"));
	await waitFor(() => expect(input).toHaveValue("D:\\Agent Tools\\codebuddy.exe"));
	fireEvent.click(screen.getByText("保存路径"));
	await waitFor(() => expect(mocks.changed).toHaveBeenCalledTimes(1));
	expect(mocks.save).toHaveBeenCalledWith("codebuddy", "D:\\Agent Tools\\codebuddy.exe");
	fireEvent.click(screen.getByText("恢复自动检测"));
	await waitFor(() => expect(input).toHaveValue(""));
	expect(mocks.save).toHaveBeenLastCalledWith("codebuddy", "");
	fireEvent.click(screen.getByText("官方安装与登录指引"));
	expect(mocks.open).toHaveBeenCalledWith("https://www.codebuddy.cn/docs/cli/installation");
});

it("retains an edited path and exposes a failed save", async () => {
	setup();
	const input = screen.getByLabelText("CodeBuddy 程序路径");
	await waitFor(() => expect(input).not.toBeDisabled());
	fireEvent.change(input, { target: { value: "D:\\custom.exe" } });
	mocks.save.mockRejectedValue(new Error("disk unavailable"));
	fireEvent.click(screen.getByText("保存路径"));
	await waitFor(() => expect(mocks.error).toHaveBeenCalled());
	expect(input).toHaveValue("D:\\custom.exe");
	expect(mocks.changed).not.toHaveBeenCalled();
});

it("prevents overwriting saved settings when loading fails", async () => {
	mocks.get.mockRejectedValue(new Error("offline"));
	setup();
	expect(await screen.findByRole("alert")).toHaveTextContent("offline");
	expect(screen.getByText("保存路径")).toBeDisabled();
	expect(screen.getByText("恢复自动检测")).toBeDisabled();
});

it("selects an installation directory and saves the validated executable returned by the server", async () => {
	setup();
	const input = screen.getByLabelText("CodeBuddy 程序路径");
	await waitFor(() => expect(input).not.toBeDisabled());
	mocks.directory.mockResolvedValue("D:\\Agent Tools");
	mocks.save.mockResolvedValue({ path: "D:\\Agent Tools\\codebuddy.exe" });
	fireEvent.click(screen.getByText("选择安装目录"));
	await waitFor(() => expect(input).toHaveValue("D:\\Agent Tools"));
	fireEvent.click(screen.getByText("保存路径"));
	await waitFor(() => expect(input).toHaveValue("D:\\Agent Tools\\codebuddy.exe"));
	expect(mocks.changed).toHaveBeenCalledTimes(1);
});
