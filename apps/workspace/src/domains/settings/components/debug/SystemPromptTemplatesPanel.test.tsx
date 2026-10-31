import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	applyPromptTemplateVersion,
	deletePromptTemplateVersion,
	listPromptTemplates,
	listPromptTemplateVersions,
	resetPromptTemplate,
	savePromptTemplateVersion,
} from "@/domains/settings/api/prompt-templates";
import { SystemPromptTemplatesPanel } from "./SystemPromptTemplatesPanel";

vi.mock("@/domains/settings/api/prompt-templates", () => ({
	applyPromptTemplateVersion: vi.fn(),
	deletePromptTemplateVersion: vi.fn(),
	listPromptTemplateVersions: vi.fn(),
	listPromptTemplates: vi.fn(),
	promptTemplatesKey: "/prompt-templates",
	promptTemplateVersionsKey: (id: string) => `/prompt-templates/${id}/versions`,
	resetPromptTemplate: vi.fn(),
	savePromptTemplateVersion: vi.fn(),
}));

const toastMock = vi.hoisted(() => ({
	error: vi.fn(),
	success: vi.fn(),
}));

vi.mock("@/hooks/useToast", () => ({
	useToast: () => toastMock,
}));

const confirmMock = vi.hoisted(() => vi.fn());

vi.mock("@/shared/components/callable/ConfirmDialog", () => ({
	confirmDialog: confirmMock,
}));

vi.mock("./SettingsMarkdownEditor", () => ({
	SettingsMarkdownEditor: () => <div aria-label="提示词编辑器" />,
	SettingsMarkdownPreview: ({ value }: { value: string }) => (
		<div aria-label="提示词预览">{value}</div>
	),
}));

const optimizeTemplate = {
	category: "assistant" as const,
	content: "只输出优化后的提示词正文",
	description: "把用户的输入改写成可直接生成的提示词。",
	id: "PROMPT_OPTIMIZE",
	name: "提示词优化助手",
	overridden: true,
	source: "user" as const,
	versionCount: 2,
};

const agentsTemplate = {
	category: "agent" as const,
	content: "你是 MediaGo Drama 的项目 Agent。",
	id: "AGENTS",
	name: "AGENTS.md",
	source: "official" as const,
};

const toolsTemplate = {
	category: "agent" as const,
	content: "工具编排策略",
	id: "TOOLS",
	name: "TOOLS.md",
	source: "official" as const,
};

const documentRulesTemplate = {
	category: "agent" as const,
	content: "文档规则",
	editable: false,
	id: "DOCUMENT_RULES",
	name: "核心文档规则",
	source: "official" as const,
};

const renderPanel = (category?: "agent" | "assistant") =>
	render(
		<SWRConfig value={{ provider: () => new Map() }}>
			<SystemPromptTemplatesPanel category={category} />
		</SWRConfig>,
	);

const version = (overrides: Partial<Record<string, unknown>>) => ({
	applied: false,
	content: "旧版本内容",
	createdAt: "2026-10-30T10:00:00Z",
	id: "ver-1",
	label: "第一次保存",
	templateId: "PROMPT_OPTIMIZE",
	...overrides,
});

describe("SystemPromptTemplatesPanel", () => {
	beforeEach(() => {
		vi.mocked(listPromptTemplates).mockResolvedValue({
			templates: [agentsTemplate, toolsTemplate, documentRulesTemplate, optimizeTemplate],
			versionLimit: 5,
		});
		vi.mocked(listPromptTemplateVersions).mockResolvedValue([
			version({
				id: "ver-2",
				label: "当前保存",
				applied: true,
				content: "只输出优化后的提示词正文",
			}),
			version({ id: "ver-1" }),
		]);
	});

	afterEach(() => {
		cleanup();
		vi.clearAllMocks();
	});

	it("系统助手分类只列出助手提示词并展示版本数量", async () => {
		renderPanel();

		const list = await screen.findByRole("listbox", { name: "系统助手提示词" });
		const options = within(list)
			.getAllByRole("option")
			.map((option) => option.textContent?.trim());
		expect(options).toEqual(["提示词优化助手已覆盖"]);
		expect(within(list).queryByText("AGENTS.md")).toBeNull();
		expect(await screen.findByText("2 / 建议 5")).toBeTruthy();
	});

	it("智能体指令分类列出可编辑的智能体指令", async () => {
		renderPanel("agent");

		const list = await screen.findByRole("listbox", { name: "智能体指令" });
		const options = within(list)
			.getAllByRole("option")
			.map((option) => option.textContent?.trim());
		expect(options).toEqual(["AGENTS.md官方默认", "TOOLS.md官方默认"]);
		expect(within(list).queryByText("核心文档规则")).toBeNull();
		expect(within(list).queryByText("提示词优化助手")).toBeNull();
	});

	it("每条提示词都说明用在哪里，并能弹出示意图", async () => {
		renderPanel();

		expect(await screen.findByText("用在哪里")).toBeTruthy();
		expect(
			screen.getByText("把你随手写下的一句话，改写成能直接交给模型的完整提示词。"),
		).toBeTruthy();
		expect(
			screen.getByText("生成工作台（图片 / 视频 / 音频 / 文本）的「优化提示词」设置区"),
		).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "看示意图" }));

		const dialog = await screen.findByRole("dialog");
		expect(within(dialog).getByText("这条提示词用在哪里")).toBeTruthy();
		expect(within(dialog).getByText("点「优化提示词」后改写的就是这里")).toBeTruthy();
		expect(
			within(dialog).getByText("改完之后，优化出来的提示词风格、详略和约束随之变化。"),
		).toBeTruthy();
	});

	it("后台自动生效的提示词会标注出来，不用用户去找入口", async () => {
		vi.mocked(listPromptTemplates).mockResolvedValue({
			templates: [
				optimizeTemplate,
				{
					category: "assistant" as const,
					content: "工具约束",
					id: "TEXT_UTILITY",
					name: "文本执行器工具约束",
					source: "official" as const,
				},
			],
			versionLimit: 5,
		});
		renderPanel();

		const list = await screen.findByRole("listbox", { name: "系统助手提示词" });
		const options = within(list).getAllByRole("option");
		fireEvent.click(options[1]);

		expect(await screen.findByText("后台自动生效")).toBeTruthy();
		expect(screen.getByText("任何一次文本调用都会带上。")).toBeTruthy();
	});

	it("切换左侧提示词会读取对应的版本历史", async () => {
		renderPanel();

		const list = await screen.findByRole("listbox", { name: "系统助手提示词" });
		const options = within(list).getAllByRole("option");
		fireEvent.click(options[0]);

		await waitFor(() => expect(listPromptTemplateVersions).toHaveBeenCalledWith("PROMPT_OPTIMIZE"));
		expect(options[0]).toHaveAttribute("aria-selected", "true");
	});

	it("保存时创建新版本并立即应用", async () => {
		vi.mocked(savePromptTemplateVersion).mockResolvedValue({
			template: { ...optimizeTemplate, content: "新内容", versionCount: 3 },
			version: version({ id: "ver-3", label: "新内容", applied: true, content: "新内容" }),
		});
		renderPanel();

		fireEvent.click(await screen.findByRole("button", { name: "保存为新版本" }));
		fireEvent.change(screen.getByLabelText("版本备注"), { target: { value: "更严格" } });
		fireEvent.click(screen.getByRole("button", { name: "保存并应用" }));

		await waitFor(() =>
			expect(savePromptTemplateVersion).toHaveBeenCalledWith("PROMPT_OPTIMIZE", {
				content: optimizeTemplate.content,
				label: "更严格",
			}),
		);
		expect(toastMock.success).toHaveBeenCalledWith("已保存为新版本并应用");
	});

	it("应用旧版本会调用应用接口", async () => {
		vi.mocked(applyPromptTemplateVersion).mockResolvedValue({
			...optimizeTemplate,
			content: "旧版本内容",
		});
		renderPanel();

		const applyButtons = await screen.findAllByRole("button", { name: "应用" });
		fireEvent.click(applyButtons[0]);

		await waitFor(() =>
			expect(applyPromptTemplateVersion).toHaveBeenCalledWith("PROMPT_OPTIMIZE", "ver-1"),
		);
		expect(toastMock.success).toHaveBeenCalledWith("已应用该版本");
	});

	it("删除版本需要确认", async () => {
		confirmMock.mockResolvedValue(true);
		vi.mocked(deletePromptTemplateVersion).mockResolvedValue({
			...optimizeTemplate,
			versionCount: 1,
		});
		renderPanel();

		fireEvent.click(await screen.findByRole("button", { name: "删除版本 第一次保存" }));

		await waitFor(() =>
			expect(deletePromptTemplateVersion).toHaveBeenCalledWith("PROMPT_OPTIMIZE", "ver-1"),
		);
		expect(toastMock.success).toHaveBeenCalledWith("版本已删除");
	});

	it("恢复默认保留版本历史并提示可切回", async () => {
		vi.mocked(resetPromptTemplate).mockResolvedValue({
			...optimizeTemplate,
			content: "官方默认内容",
			overridden: false,
			source: "official",
		});
		renderPanel();

		fireEvent.click(await screen.findByRole("button", { name: "恢复默认" }));

		await waitFor(() => expect(resetPromptTemplate).toHaveBeenCalledWith("PROMPT_OPTIMIZE"));
		expect(toastMock.success).toHaveBeenCalledWith("已恢复官方默认", {
			description: "已保存的版本仍然保留，可随时切回。",
		});
	});

	it("版本达到建议上限时给出提醒但仍允许继续保存", async () => {
		vi.mocked(listPromptTemplates).mockResolvedValue({
			templates: [{ ...optimizeTemplate, versionCount: 5 }],
			versionLimit: 5,
		});
		vi.mocked(listPromptTemplateVersions).mockResolvedValue(
			Array.from({ length: 5 }, (_, index) =>
				version({ id: `ver-${index}`, label: `版本 ${index}`, applied: index === 0 }),
			),
		);
		renderPanel();

		expect(
			await screen.findByText(
				"这条提示词已保存 5 个版本，建议不超过 5 个；仍可继续保存，但建议先删除不再需要的版本。",
			),
		).toBeTruthy();
		const saveButton = screen.getByRole("button", { name: "保存为新版本" });
		expect(saveButton.hasAttribute("disabled")).toBe(false);
	});
});
