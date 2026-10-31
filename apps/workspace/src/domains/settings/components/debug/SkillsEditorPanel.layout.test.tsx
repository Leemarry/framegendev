import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listSkills } from "@/domains/settings/api/skills";
import {
	getPromptPackContents,
	listPromptPacks,
	removePromptPackEntry,
	resetPromptPackEntry,
	setDefaultSkillEnabled,
	updatePromptPackEntry,
} from "@/domains/settings/api/packs";
import type { PromptPack, PromptPackContents, PromptPackEntry } from "@/domains/settings/api/packs";
import { confirmDialog } from "@/shared/components/callable/ConfirmDialog";
import { SkillsEditorPanel } from "./SkillsEditorPanel";

vi.mock("@/domains/settings/api/skills", () => ({
	createSkill: vi.fn(),
	listSkills: vi.fn(),
	skillsKey: "/skills",
}));
vi.mock("@/domains/settings/api/packs", () => ({
	getPromptPackContents: vi.fn(),
	listPromptPacks: vi.fn(),
	updatePromptPackEntry: vi.fn(),
	removePromptPackEntry: vi.fn(),
	resetPromptPackEntry: vi.fn(),
	setDefaultSkillEnabled: vi.fn(),
	promptPacksKey: "/packs",
}));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/shared/components/callable/ConfirmDialog", () => ({ confirmDialog: vi.fn() }));
vi.mock("./PromptPackActionsSlot", () => ({
	PromptPackActions: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("./SettingsMarkdownEditor", () => ({
	SettingsMarkdownEditor: ({
		value,
		onChange,
	}: {
		value: string;
		onChange: (value: string) => void;
	}) => (
		<textarea
			aria-label="编辑正文"
			value={value}
			onChange={(event) => onChange(event.target.value)}
		/>
	),
	SettingsMarkdownPreview: ({ className, value }: { className?: string; value: string }) => (
		<div aria-label="Skill Markdown 预览" className={className}>
			{value}
		</div>
	),
}));

const pack = (id: string, source: PromptPack["source"], enabled = true): PromptPack => ({
	id,
	name: id,
	version: "1",
	source,
	enabled,
	skillToggleSupported: source === "default",
});
const entry = (
	packId: string,
	slug: string,
	title: string,
	body: string,
	group: string,
): PromptPackEntry => ({
	id: `${packId}/skill/${slug}`,
	packId,
	kind: "skill",
	slug,
	name: slug,
	title,
	body,
	description: `${title}说明`,
	source: "pack",
	metadata: { group, hint: { document_category: "character" } },
});
let packs: PromptPack[];
let contents: Record<string, PromptPackContents>;
const renderPanel = () =>
	render(
		<SWRConfig value={{ provider: () => new Map() }}>
			<SkillsEditorPanel />
		</SWRConfig>,
	);

describe("skill catalog displays owned entries", () => {
	beforeEach(() => {
		packs = [
			pack("builtin", "default"),
			{
				...pack("drama-plus", "local"),
				runtime: {
					priority: 200,
					overrides: {
						"character-writer": "drama-character-writer",
						"character-image": "drama-character-prompt",
					},
				},
			},
			pack("protected", "imported"),
		];
		contents = {
			builtin: {
				pack: packs[0],
				entries: [
					entry("builtin", "character-writer", "角色设定写作", "默认人物原文", "写作"),
					entry("builtin", "character-image", "角色出图规范", "默认出图原文", "出图规范"),
				],
			},
			"drama-plus": {
				pack: packs[1],
				entries: [
					entry(
						"drama-plus",
						"drama-character-writer",
						"Plus 角色设定",
						"Plus 完整外观设定",
						"设定写作",
					),
					entry("drama-plus", "drama-character-prompt", "Plus 角色出图", "Plus 出图正文", "出图"),
				],
			},
		};
		vi.mocked(listPromptPacks).mockImplementation(async () => packs);
		vi.mocked(getPromptPackContents).mockImplementation(async (id) => contents[id]);
		vi.mocked(listSkills).mockResolvedValue([
			{
				name: "character-writer",
				title: "Plus 角色设定",
				description: "",
				packId: "drama-plus",
				source: "pack",
			},
			{
				name: "character-image",
				title: "Plus 角色出图",
				description: "",
				packId: "drama-plus",
				source: "pack",
			},
			{
				name: "drama-character-writer",
				title: "Plus 角色设定",
				description: "",
				packId: "drama-plus",
				source: "pack",
			},
			{
				name: "drama-character-prompt",
				title: "Plus 角色出图",
				description: "",
				packId: "drama-plus",
				source: "pack",
			},
			{ name: "restricted", title: "受保护", description: "", packId: "protected", source: "pack" },
		]);
	});
	afterEach(() => {
		cleanup();
		vi.resetAllMocks();
	});

	it("shows default source and takeover without listing aliases as extra Plus entries", async () => {
		renderPanel();
		expect(await screen.findByText("默认人物原文")).toBeInTheDocument();
		const nav = screen.getByRole("navigation", { name: "Skill 列表" });
		expect(within(nav).getAllByRole("button")).toHaveLength(5);
		expect(within(nav).getByRole("button", { name: "查看 Skill 受保护" })).toBeDisabled();
		expect(vi.mocked(getPromptPackContents)).not.toHaveBeenCalledWith("protected");
		expect(screen.getByText(/调用时由/)).toHaveTextContent("drama-plus");
		fireEvent.click(screen.getByRole("button", { name: "Plus 角色设定" }));
		expect(await screen.findByText("Plus 完整外观设定")).toBeInTheDocument();
		expect(screen.getByText("兼容名称：character-writer")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "设定写作" })).toBeInTheDocument();
	});

	it("keeps two identical slugs in separate packs and writes the selected pack only", async () => {
		contents["drama-plus"].entries.push(
			entry("drama-plus", "character-writer", "同名本地条目", "本地旧正文", "写作"),
		);
		vi.mocked(updatePromptPackEntry).mockImplementation(async (_packId, _entryId, input) => ({
			...contents["drama-plus"].entries[2],
			body: input.body,
		}));
		renderPanel();
		fireEvent.click(await screen.findByRole("button", { name: "查看 Skill 同名本地条目" }));
		expect(await screen.findByText("本地旧正文")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "编辑" }));
		fireEvent.change(screen.getByRole("textbox", { name: "编辑正文" }), {
			target: { value: "本地新正文" },
		});
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() =>
			expect(updatePromptPackEntry).toHaveBeenCalledWith(
				"drama-plus",
				"drama-plus/skill/character-writer",
				expect.objectContaining({
					name: "同名本地条目",
					body: "本地新正文",
					metadata: { group: "写作", hint: { document_category: "character" } },
				}),
			),
		);
		expect(contents.builtin.entries[0].body).toBe("默认人物原文");
	});

	it("stops before overwriting an entry changed by another operation", async () => {
		renderPanel();
		fireEvent.click(await screen.findByRole("button", { name: "查看 Skill Plus 角色设定" }));
		fireEvent.click(screen.getByRole("button", { name: "编辑" }));
		fireEvent.change(screen.getByRole("textbox", { name: "编辑正文" }), {
			target: { value: "我的草稿" },
		});
		contents["drama-plus"] = {
			...contents["drama-plus"],
			entries: contents["drama-plus"].entries.map((item, index) =>
				index === 0 ? { ...item, body: "其他人已保存" } : item,
			),
		};
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		expect(await screen.findByText("技能已被其他操作修改，请刷新后重新编辑。")).toBeInTheDocument();
		expect(updatePromptPackEntry).not.toHaveBeenCalled();
		expect(screen.getByRole("textbox", { name: "编辑正文" })).toHaveValue("我的草稿");
	});

	it("resets and removes only the selected local package entry", async () => {
		vi.mocked(resetPromptPackEntry).mockResolvedValue(contents["drama-plus"].entries[0]);
		vi.mocked(removePromptPackEntry).mockResolvedValue();
		contents["drama-plus"].entries.push({
			...entry("drama-plus", "custom-skill", "新增技能", "自定义正文", "写作"),
			source: "user",
		});
		renderPanel();
		fireEvent.click(await screen.findByRole("button", { name: "查看 Skill Plus 角色设定" }));
		fireEvent.click(screen.getByRole("button", { name: "恢复默认" }));
		await act(async () => {
			await vi.mocked(confirmDialog).mock.calls.at(-1)?.[0].onConfirm?.();
		});
		expect(resetPromptPackEntry).toHaveBeenCalledWith(
			"drama-plus",
			"drama-plus/skill/drama-character-writer",
		);
		expect(screen.getByRole("button", { name: "删除" })).toBeDisabled();
		fireEvent.click(screen.getByRole("button", { name: "查看 Skill 新增技能" }));
		fireEvent.click(screen.getByRole("button", { name: "删除" }));
		await act(async () => {
			await vi.mocked(confirmDialog).mock.calls.at(-1)?.[0].onConfirm?.();
		});
		expect(removePromptPackEntry).toHaveBeenCalledWith(
			"drama-plus",
			"drama-plus/skill/custom-skill",
		);
		expect(contents.builtin.entries[0].body).toBe("默认人物原文");
	});

	it("marks disabled packs while keeping their entries readable", async () => {
		packs = packs.map((item) => (item.id === "drama-plus" ? { ...item, enabled: false } : item));
		vi.mocked(listSkills).mockResolvedValue([
			{
				name: "character-writer",
				title: "角色设定写作",
				description: "",
				packId: "builtin",
				source: "pack",
			},
		]);
		renderPanel();
		fireEvent.click(await screen.findByRole("button", { name: "查看 Skill Plus 角色设定" }));
		expect(await screen.findByText("Plus 完整外观设定")).toBeInTheDocument();
		expect(screen.getByText("所属技能包已停用")).toBeInTheDocument();
	});

	it("toggles only the default entry and keeps an arbitrary external override visible", async () => {
		vi.mocked(setDefaultSkillEnabled).mockImplementation(async (packId, slug, enabled) => {
			packs = packs.map((pack) =>
				pack.id === packId
					? { ...pack, runtime: { ...pack.runtime, disabledSkills: enabled ? [] : [slug] } }
					: pack,
			);
			return packs[0];
		});
		renderPanel();
		expect(await screen.findByText("默认人物原文")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("switch", { name: "启用默认技能 角色设定写作" }));
		await waitFor(() =>
			expect(setDefaultSkillEnabled).toHaveBeenCalledWith("builtin", "character-writer", false),
		);
		expect(await screen.findByText("默认技能已停用")).toBeInTheDocument();
		expect(screen.getByText(/调用时由/)).toHaveTextContent("drama-plus");
		expect(screen.getByRole("switch", { name: "启用默认技能 角色设定写作" })).not.toBeChecked();
	});

	it("does not offer a working switch when connected to an older backend", async () => {
		packs = packs.map((item) =>
			item.source === "default" ? { ...item, skillToggleSupported: undefined } : item,
		);
		renderPanel();
		expect(await screen.findByText("默认人物原文")).toBeInTheDocument();
		expect(screen.getByRole("switch", { name: "启用默认技能 角色设定写作" })).toBeDisabled();
		expect(
			screen.getByText("当前后端尚未支持单项开关，需要更新后端才能使用。"),
		).toBeInTheDocument();
		expect(setDefaultSkillEnabled).not.toHaveBeenCalled();
	});
});
