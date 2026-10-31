import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { MarkdownSectionContext } from "@/domains/documents/components/tiptap/section-context";

import { DirectorAssistantPanel } from "./DirectorAssistantPanel";

afterEach(cleanup);

const storyboard: MarkdownSectionContext = {
	blockId: "block-2",
	documentId: "doc-1",
	headingLevel: 2,
	headingOccurrence: 2,
	headingText: "段02 10.5s | 嫦娥与首付",
	markdown: "## 段02\n\n中景，嫦娥把茶杯推到桌子中央。",
	plainText: "段02 10.5s | 嫦娥与首付\n中景，嫦娥把茶杯推到桌子中央。",
	prompt: "按此分镜生成",
};

describe("DirectorAssistantPanel", () => {
	it("显示关联分镜，并允许在有分镜时直接生成", async () => {
		const onApply = vi.fn().mockResolvedValue({
			summary: "已生成基础场景。",
			plan: { characters: [], props: [], cameras: [] },
		});
		render(
			<DirectorAssistantPanel
				open
				onClose={vi.fn()}
				onApply={onApply}
				onPreview={vi.fn()}
				onConfirm={vi.fn()}
				storyboard={storyboard}
				isApplying={false}
			/>,
		);

		expect(screen.getByText("已关联分镜")).toBeTruthy();
		expect(screen.getByText("段02 10.5s | 嫦娥与首付")).toBeTruthy();
		const send = screen.getByRole("button", { name: "生成基础场景" });
		expect(send).not.toBeDisabled();
		fireEvent.click(send);

		await waitFor(() => expect(onApply).toHaveBeenCalledWith("", "drama-storyboard-shot"));
		expect(await screen.findByText("已生成基础场景。")).toBeTruthy();
		expect(screen.getAllByText("按当前分镜搭建基础场景").length).toBeGreaterThan(0);
	});

	it("默认显示分镜与空间连续性技能，输入斜杠可打开技能菜单", async () => {
		render(
			<DirectorAssistantPanel
				open
				onClose={vi.fn()}
				onApply={vi.fn()}
				onPreview={vi.fn()}
				onConfirm={vi.fn()}
				isApplying={false}
			/>,
		);

		expect(screen.getByText("分镜与空间连续性")).toBeTruthy();
		fireEvent.change(screen.getByLabelText("描述想搭建或修改的场景"), {
			target: { value: "/分镜", selectionStart: 3 },
		});
		expect(await screen.findByRole("listbox", { name: "Skill 列表" })).toBeTruthy();
	});

	it("没有分镜且没输入时不发送", () => {
		const onApply = vi.fn();
		render(
			<DirectorAssistantPanel
				open
				onClose={vi.fn()}
				onApply={onApply}
				onPreview={vi.fn()}
				onConfirm={vi.fn()}
				isApplying={false}
			/>,
		);

		expect(screen.getByRole("button", { name: "生成基础场景" })).toBeDisabled();
		expect(screen.getByText("未关联分镜，仅按聊天描述搭建")).toBeTruthy();
	});

	it("外部首句只送入一次会话", async () => {
		const onApply = vi
			.fn()
			.mockResolvedValue({ summary: "收到。", plan: { characters: [], props: [], cameras: [] } });
		const view = render(
			<DirectorAssistantPanel
				open
				onClose={vi.fn()}
				onApply={onApply}
				onPreview={vi.fn()}
				onConfirm={vi.fn()}
				storyboard={storyboard}
				initialPrompt="把当前机位改成近景"
				initialPromptKey={1}
				isApplying={false}
			/>,
		);

		await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1));
		expect(onApply).toHaveBeenCalledWith("把当前机位改成近景", "drama-storyboard-shot");

		view.rerender(
			<DirectorAssistantPanel
				open
				onClose={vi.fn()}
				onApply={onApply}
				onPreview={vi.fn()}
				onConfirm={vi.fn()}
				storyboard={storyboard}
				initialPrompt="把当前机位改成近景"
				initialPromptKey={1}
				isApplying={false}
			/>,
		);
		expect(onApply).toHaveBeenCalledTimes(1);
	});

	it("失败时把可读原因留在对话里，不伪造成功", async () => {
		const onApply = vi.fn().mockRejectedValue(new Error("没有可用的文本模型"));
		render(
			<DirectorAssistantPanel
				open
				onClose={vi.fn()}
				onApply={onApply}
				onPreview={vi.fn()}
				onConfirm={vi.fn()}
				storyboard={storyboard}
				isApplying={false}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: "生成基础场景" }));
		expect(await screen.findByText("搭建失败：没有可用的文本模型")).toBeTruthy();
	});
});

it("keeps generated plan as an editable draft until preview or apply", async () => {
	const plan = {
		characters: [
			{
				name: "小明",
				keyframes: [
					{ time: 0, pose: "stand" },
					{ time: 2, position: [2, 0, 0] },
				],
			},
		],
		props: [],
		cameras: [],
	};
	const onPreview = vi.fn();
	const onConfirm = vi.fn();
	render(
		<DirectorAssistantPanel
			open
			onClose={vi.fn()}
			onApply={vi.fn().mockResolvedValue({ summary: "动作计划", plan })}
			onPreview={onPreview}
			onConfirm={onConfirm}
			storyboard={storyboard}
			isApplying={false}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "生成基础场景" }));
	const editor = await screen.findByLabelText("编辑场景计划");
	expect(onConfirm).not.toHaveBeenCalled();
	fireEvent.change(editor, {
		target: {
			value: JSON.stringify({ ...plan, characters: [{ ...plan.characters[0], name: "小红" }] }),
		},
	});
	fireEvent.click(screen.getByRole("button", { name: "预览计划" }));
	expect(onPreview.mock.lastCall?.[0].characters[0].name).toBe("小红");
	expect(onConfirm).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "应用到场景" }));
	expect(onConfirm.mock.lastCall?.[0].characters[0].name).toBe("小红");
});

it("uses the edited draft for a follow-up request and can restore it", async () => {
	const plan = { characters: [{ name: "小明" }], props: [], cameras: [] };
	const revised = { ...plan, characters: [{ name: "小红" }] };
	const generate = vi
		.fn()
		.mockResolvedValueOnce({ summary: "初版", plan })
		.mockResolvedValueOnce({ summary: "新版", plan: revised });
	render(
		<DirectorAssistantPanel
			open
			onClose={vi.fn()}
			onApply={generate}
			onPreview={vi.fn()}
			onConfirm={vi.fn()}
			isApplying={false}
			storyboard={storyboard}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "生成基础场景" }));
	const editor = await screen.findByLabelText("编辑场景计划");
	const edited = { ...plan, characters: [{ name: "手改角色" }] };
	fireEvent.change(editor, { target: { value: JSON.stringify(edited) } });
	fireEvent.change(screen.getByLabelText("描述想搭建或修改的场景"), {
		target: { value: "镜头推近" },
	});
	fireEvent.click(screen.getByRole("button", { name: "生成基础场景" }));
	await waitFor(() =>
		expect(generate).toHaveBeenLastCalledWith("镜头推近", "drama-storyboard-shot", edited),
	);
	await screen.findByText("新版");
	fireEvent.click(screen.getByRole("button", { name: "恢复上一版计划" }));
	expect(JSON.parse((editor as HTMLTextAreaElement).value)).toEqual(edited);
});

it("shows invalid motion edits instead of silently applying them", async () => {
	const plan = {
		characters: [{ name: "小明", keyframes: [{ time: 1, position: [1, 0, 0] }] }],
		props: [],
		cameras: [],
	};
	const confirm = vi.fn();
	render(
		<DirectorAssistantPanel
			open
			onClose={vi.fn()}
			onApply={vi.fn().mockResolvedValue({ summary: "计划", plan })}
			onPreview={vi.fn()}
			onConfirm={confirm}
			isApplying={false}
			storyboard={storyboard}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "生成基础场景" }));
	const editor = await screen.findByLabelText("编辑场景计划");
	fireEvent.change(editor, {
		target: {
			value: JSON.stringify({
				...plan,
				characters: [{ name: "小明", keyframes: [{ time: 1, position: [1, 2] }] }],
			}),
		},
	});
	fireEvent.click(screen.getByRole("button", { name: "应用到场景" }));
	expect(screen.getByRole("alert")).toHaveTextContent("position");
	expect(confirm).not.toHaveBeenCalled();
});

it("shows scene conflicts and keeps the draft when preview fails", async () => {
	const plan = { characters: [{ name: "小明" }], props: [], cameras: [] };
	render(
		<DirectorAssistantPanel
			open
			onClose={vi.fn()}
			onApply={vi.fn().mockResolvedValue({ summary: "计划", plan })}
			onPreview={(value) => {
				if (value) throw new Error("角色名称重复");
			}}
			onConfirm={vi.fn()}
			isApplying={false}
			storyboard={storyboard}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "生成基础场景" }));
	await screen.findByLabelText("编辑场景计划");
	fireEvent.click(screen.getByRole("button", { name: "预览计划" }));
	expect(screen.getByRole("alert")).toHaveTextContent("角色名称重复");
	expect(screen.getByLabelText("编辑场景计划")).toBeInTheDocument();
});

it("edits character and camera keyframes through controls while preserving other draft fields", async () => {
	const plan = {
		characters: [
			{ name: "小明", keyframes: [{ time: 2, position: [1, 0, 0], pose: "walk", custom: "keep" }] },
		],
		props: [{ name: "桌子", geometry: "box" }],
		cameras: [{ name: "主机位", keyframes: [{ time: 2, position: [0, 1, 5], fov: 50 }] }],
	};
	const preview = vi.fn();
	render(
		<DirectorAssistantPanel
			open
			onClose={vi.fn()}
			onApply={vi.fn().mockResolvedValue({ summary: "动作计划", plan })}
			onPreview={preview}
			onConfirm={vi.fn()}
			isApplying={false}
			storyboard={storyboard}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "生成基础场景" }));
	const position = await screen.findByLabelText("角色 小明 第1帧 位置（米） X");
	fireEvent.change(position, { target: { value: "3" } });
	fireEvent.change(screen.getByLabelText("角色 小明 第1帧 姿势"), { target: { value: "stand" } });
	fireEvent.change(screen.getByLabelText("机位 主机位 第1帧 视野"), { target: { value: "40" } });
	fireEvent.click(screen.getByRole("button", { name: "预览计划" }));
	const edited = preview.mock.lastCall?.[0];
	expect(edited.characters[0].keyframes[0]).toMatchObject({
		time: 2,
		position: [3, 0, 0],
		pose: "stand",
		custom: "keep",
	});
	expect(edited.cameras[0].keyframes[0].fov).toBe(40);
	expect(edited.props).toEqual(plan.props);
});
