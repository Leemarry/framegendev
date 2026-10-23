import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pickDesktopDirectory } from "@/shared/desktop/actions";
import { isDesktopRuntime } from "@/shared/desktop/runtime";
import {
	getRuntimeSourceSettings,
	getRuntimeWorkspace,
	resetRuntimeSourceSettings,
	resetRuntimeWorkspace,
	saveRuntimeSourceSection,
	saveRuntimeWorkspace,
	setRuntimeActiveProfile,
	setRuntimeOfficialFallback,
	type RuntimeSourceSection,
	type RuntimeSourceSettings,
	type RuntimeWorkspaceSettings,
} from "../api/runtime-settings";
import { RuntimeInstallSettingsPanel } from "./RuntimeInstallSettingsPanel";

vi.mock("../api/runtime-settings", () => ({
	runtimeSourceSettingsKey: "/settings/runtime/source-settings",
	runtimeWorkspaceKey: "/settings/runtime/workspace",
	getRuntimeSourceSettings: vi.fn(),
	getRuntimeWorkspace: vi.fn(),
	saveRuntimeSourceSection: vi.fn(),
	setRuntimeActiveProfile: vi.fn(),
	setRuntimeOfficialFallback: vi.fn(),
	resetRuntimeSourceSettings: vi.fn(),
	saveRuntimeWorkspace: vi.fn(),
	resetRuntimeWorkspace: vi.fn(),
}));
vi.mock("@/shared/desktop/actions", () => ({ pickDesktopDirectory: vi.fn() }));
vi.mock("@/shared/desktop/runtime", () => ({ isDesktopRuntime: vi.fn() }));

const settings: RuntimeSourceSettings = {
	schemaVersion: 3,
	activeProfile: "cn",
	officialFallback: true,
	profiles: [
		{ id: "cn", label: "国内镜像" },
		{ id: "official", label: "官方源" },
	],
	sections: [
		{
			id: "comfyui",
			label: "ComfyUI",
			groups: [
				{
					id: "source",
					label: "源码",
					fields: [
						{
							id: "repositoryUrls",
							label: "ComfyUI 源码地址",
							type: "url-list",
							required: true,
						},
					],
				},
				{
					id: "python",
					label: "Python 环境",
					fields: [{ id: "pythonIndexUrls", label: "Python 包索引", type: "url-list" }],
				},
			],
			profileValues: {
				cn: {
					repositoryUrls: ["https://github.com/comfyanonymous/ComfyUI.git"],
					pythonIndexUrls: ["https://pypi.tuna.tsinghua.edu.cn/simple"],
				},
				official: {
					repositoryUrls: ["https://github.com/comfyanonymous/ComfyUI.git"],
					pythonIndexUrls: ["https://pypi.org/simple"],
				},
			},
		},
		{
			id: "runtime",
			label: "Runtime",
			groups: [
				{
					id: "runtime",
					label: "Runtime 引擎",
					fields: [
						{
							id: "processComposeDownloadUrls",
							label: "process-compose 下载地址",
							type: "url-list",
						},
					],
				},
			],
			profileValues: {
				cn: { processComposeDownloadUrls: [] },
				official: { processComposeDownloadUrls: [] },
			},
		},
	],
};

const workspace: RuntimeWorkspaceSettings = {
	path: "E:/runtime",
	custom: false,
	canChange: true,
};

const mount = () =>
	render(
		<SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
			<RuntimeInstallSettingsPanel />
		</SWRConfig>,
	);

const savedSection = (sectionID: string): RuntimeSourceSection => {
	const section = settings.sections.find((candidate) => candidate.id === sectionID);
	if (!section) throw new Error(`missing section ${sectionID}`);
	return section;
};

describe("RuntimeInstallSettingsPanel", () => {
	beforeEach(() => {
		vi.resetAllMocks();
		vi.mocked(getRuntimeSourceSettings).mockResolvedValue(settings);
		vi.mocked(getRuntimeWorkspace).mockResolvedValue(workspace);
		vi.mocked(saveRuntimeSourceSection).mockImplementation(async (sectionID) =>
			savedSection(sectionID),
		);
		vi.mocked(setRuntimeActiveProfile).mockResolvedValue({
			...settings,
			activeProfile: "official",
		});
		vi.mocked(setRuntimeOfficialFallback).mockResolvedValue({
			...settings,
			officialFallback: false,
		});
		vi.mocked(resetRuntimeSourceSettings).mockResolvedValue(settings);
		vi.mocked(saveRuntimeWorkspace).mockResolvedValue({
			...workspace,
			path: "E:/new-runtime",
			custom: true,
		});
		vi.mocked(resetRuntimeWorkspace).mockResolvedValue(workspace);
		vi.mocked(isDesktopRuntime).mockReturnValue(true);
		vi.mocked(pickDesktopDirectory).mockResolvedValue("E:/new-runtime");
	});
	afterEach(cleanup);

	it("renders the install workspace and download-source fields", async () => {
		mount();
		expect(await screen.findByDisplayValue("E:/runtime")).toBeInTheDocument();
		expect(screen.getByRole("tab", { name: "ComfyUI" })).toHaveAttribute("aria-selected", "true");
		expect(
			screen.getByDisplayValue("https://github.com/comfyanonymous/ComfyUI.git"),
		).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "保存配置" })).toBeDisabled();
	});

	it("saves only the active section with edited addresses", async () => {
		mount();
		const input = await screen.findByLabelText("ComfyUI 源码地址 1");
		fireEvent.change(input, { target: { value: "https://mirror.example/ComfyUI.git" } });
		expect(screen.getByText("有未保存修改")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "保存配置" }));
		await waitFor(() =>
			expect(saveRuntimeSourceSection).toHaveBeenCalledWith("comfyui", "cn", {
				repositoryUrls: ["https://mirror.example/ComfyUI.git"],
				pythonIndexUrls: ["https://pypi.tuna.tsinghua.edu.cn/simple"],
			}),
		);
	});

	it("asks how to handle unsaved edits before switching download source", async () => {
		mount();
		fireEvent.change(await screen.findByLabelText("ComfyUI 源码地址 1"), {
			target: { value: "https://mirror.example/ComfyUI.git" },
		});
		fireEvent.change(screen.getByLabelText("下载源"), { target: { value: "official" } });
		const dialog = await screen.findByRole("alertdialog");
		expect(within(dialog).getByText("当前配置尚未保存")).toBeInTheDocument();
		fireEvent.click(within(dialog).getByRole("button", { name: "放弃修改并切换" }));
		await waitFor(() => expect(setRuntimeActiveProfile).toHaveBeenCalledWith("official"));
	});

	it("toggles the official fallback", async () => {
		mount();
		const fallback = await screen.findByRole("switch", { name: "镜像失败时使用官方配置" });
		fireEvent.click(fallback);
		await waitFor(() => expect(setRuntimeOfficialFallback).toHaveBeenCalledWith(false));
	});

	it("resets the source settings after confirmation", async () => {
		mount();
		await screen.findByDisplayValue("E:/runtime");
		fireEvent.click(screen.getByRole("button", { name: "恢复默认" }));
		const dialog = await screen.findByRole("alertdialog");
		expect(within(dialog).getByText("恢复默认下载配置？")).toBeInTheDocument();
		fireEvent.click(within(dialog).getByRole("button", { name: "恢复默认" }));
		await waitFor(() => expect(resetRuntimeSourceSettings).toHaveBeenCalledTimes(1));
	});

	it("chooses a new install workspace and persists it", async () => {
		mount();
		await screen.findByDisplayValue("E:/runtime");
		fireEvent.click(screen.getByRole("button", { name: "选择位置" }));
		await waitFor(() =>
			expect(pickDesktopDirectory).toHaveBeenCalledWith("选择本地生成服务存储位置"),
		);
		await waitFor(() => expect(saveRuntimeWorkspace).toHaveBeenCalledWith("E:/new-runtime"));
		expect(await screen.findByDisplayValue("E:/new-runtime")).toBeInTheDocument();
	});

	it("disables workspace changes while runtime services are installed", async () => {
		vi.mocked(getRuntimeWorkspace).mockResolvedValue({
			...workspace,
			canChange: false,
			blockReasonCode: "runtime_projects_installed",
			blockReason: "已有本地生成服务，请先卸载后再更改安装位置",
		});
		mount();
		expect(
			await screen.findByText("已有本地生成服务，请先卸载后再更改安装位置"),
		).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "选择位置" })).toBeDisabled();
		expect(screen.getByRole("button", { name: "恢复默认位置" })).toBeDisabled();
	});
});
