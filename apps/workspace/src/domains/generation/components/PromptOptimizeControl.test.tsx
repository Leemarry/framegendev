import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PromptOptimizeModelOption } from "@/domains/generation/hooks/usePromptOptimize";
import { PromptOptimizeControl } from "./PromptOptimizeControl";

const skillItem = {
	categoryLabel: "技能包",
	id: "skill-cinematic",
	name: "电影感镜头",
	prompt: "生成一段电影感视频镜头：明确主体运动、景别变化和光线方向。",
	sourceLabel: "来自包",
};

const textModelOption = {
	family: { id: "gpt", kind: "text", label: "GPT" },
	id: "openrouter.gpt-5.5",
	label: "GPT-5.5 Text · OpenRouter",
	providerName: "OpenRouter",
	providerType: "aggregator",
	route: {
		adapter: "openai.responses",
		async: false,
		configured: true,
		docUrl: "",
		familyId: "gpt",
		id: "openrouter.gpt-5.5",
		kind: "text",
		label: "GPT-5.5 Text · OpenRouter",
		model: "gpt-5.5",
		params: [],
		provider: "openrouter",
		status: "available",
		supportsReferenceUrls: false,
		versionId: "gpt-5.5",
	},
	version: {
		canonicalModel: "gpt-5.5",
		capabilities: { async: false, supportsReferenceUrls: false },
		familyId: "gpt",
		id: "gpt-5.5",
		kind: "text",
		label: "GPT-5.5 Text",
	},
} as PromptOptimizeModelOption;

const openControl = () => fireEvent.click(screen.getByRole("button", { name: "优化提示词" }));
const modelPicker = () => screen.getByRole("button", { name: "优化模型" });

describe("PromptOptimizeControl", () => {
	afterEach(() => {
		cleanup();
		// 技能包会被记成「上次使用」，不清理会让默认选中渗到下一条用例。
		window.localStorage.clear();
	});

	it("allows video optimization without a reference item", () => {
		const onOptimize = vi.fn();
		render(
			<PromptOptimizeControl
				allowEmptyReference
				canOptimize
				codexAvailable
				isOptimizing={false}
				items={[]}
				modelOptions={[]}
				onOptimize={onOptimize}
				onOptimizeAndSubmit={vi.fn()}
				onSelectModel={vi.fn()}
			/>,
		);
		openControl();
		fireEvent.click(screen.getByRole("button", { name: "优化" }));
		expect(onOptimize).toHaveBeenCalledWith(expect.objectContaining({ prompt: "" }), undefined);
	});

	it("shows the signed-in Codex fallback when no text route is configured", async () => {
		render(
			<PromptOptimizeControl
				canOptimize
				codexAvailable
				isOptimizing={false}
				items={[]}
				modelOptions={[]}
				onOptimize={vi.fn()}
				onOptimizeAndSubmit={vi.fn()}
				onSelectModel={vi.fn()}
			/>,
		);

		openControl();

		expect(modelPicker()).toHaveTextContent("Codex");
		expect(screen.queryByText("无可用文本模型")).not.toBeInTheDocument();
	});

	it("keeps Codex as the default while configured text models remain selectable", () => {
		const onSelectModel = vi.fn();
		render(
			<PromptOptimizeControl
				canOptimize
				codexAvailable
				isOptimizing={false}
				items={[]}
				modelOptions={[textModelOption]}
				onOptimize={vi.fn()}
				onOptimizeAndSubmit={vi.fn()}
				onSelectModel={onSelectModel}
			/>,
		);

		openControl();
		expect(modelPicker()).toHaveTextContent("Codex");

		// 两栏结构：先点供应商换右栏，再点该供应商下的模型。
		fireEvent.click(modelPicker());
		fireEvent.click(screen.getByText("OpenRouter"));
		fireEvent.click(screen.getByText("GPT-5.5 Text"));

		expect(onSelectModel).toHaveBeenCalledWith("openrouter.gpt-5.5");
	});

	it("lets a user switch a configured text model back to Codex", () => {
		const onSelectModel = vi.fn();
		render(
			<PromptOptimizeControl
				canOptimize
				codexAvailable
				isOptimizing={false}
				items={[]}
				modelOptions={[textModelOption]}
				onOptimize={vi.fn()}
				onOptimizeAndSubmit={vi.fn()}
				onSelectModel={onSelectModel}
				selectedModelRouteId={textModelOption.id}
			/>,
		);

		openControl();
		// 关闭状态就要能看出选了哪个模型、属于哪家供应商。
		expect(modelPicker()).toHaveTextContent("GPT-5.5 Text · OpenRouter");

		fireEvent.click(modelPicker());
		fireEvent.click(screen.getByText("Codex"));

		expect(onSelectModel).toHaveBeenCalledWith("");
	});

	it("disables the picker when neither Codex nor a text route exists", () => {
		render(
			<PromptOptimizeControl
				canOptimize
				isOptimizing={false}
				items={[]}
				modelOptions={[]}
				onOptimize={vi.fn()}
				onOptimizeAndSubmit={vi.fn()}
				onSelectModel={vi.fn()}
			/>,
		);

		openControl();

		expect(modelPicker()).toBeDisabled();
		expect(modelPicker()).toHaveTextContent("无可用文本模型");
	});

	it("shows the previous-shot switch only for storyboard video and forwards changes", () => {
		const onReferencePreviousShotChange = vi.fn();
		render(
			<PromptOptimizeControl
				canOptimize
				canReferencePreviousShot
				codexAvailable
				isOptimizing={false}
				items={[]}
				modelOptions={[]}
				onOptimize={vi.fn()}
				onOptimizeAndSubmit={vi.fn()}
				onReferencePreviousShotChange={onReferencePreviousShotChange}
				onSelectModel={vi.fn()}
			/>,
		);

		openControl();

		const checkbox = screen.getByRole("checkbox", { name: /关联上一段剧情/ });
		expect(checkbox).toBeChecked();
		expect(screen.getByText(/起段、换场或时间跳跃时不生效/)).toBeInTheDocument();
		fireEvent.click(checkbox);
		expect(onReferencePreviousShotChange).toHaveBeenCalledWith(false);
	});

	it("hides the previous-shot switch outside storyboard video", () => {
		render(
			<PromptOptimizeControl
				canOptimize
				codexAvailable
				isOptimizing={false}
				items={[]}
				modelOptions={[]}
				onOptimize={vi.fn()}
				onOptimizeAndSubmit={vi.fn()}
				onSelectModel={vi.fn()}
			/>,
		);

		openControl();

		expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
	});

	it("uses typed text as a custom reference when no skill pack is selected", () => {
		const onOptimize = vi.fn();
		render(
			<PromptOptimizeControl
				canOptimize
				codexAvailable
				isOptimizing={false}
				items={[skillItem]}
				modelOptions={[]}
				onOptimize={onOptimize}
				onOptimizeAndSubmit={vi.fn()}
				onSelectModel={vi.fn()}
			/>,
		);

		openControl();
		fireEvent.change(screen.getByRole("textbox", { name: "优化参考或补充要求" }), {
			target: { value: "  电影感镜头，镜头更慢  " },
		});
		fireEvent.click(screen.getByRole("button", { name: "优化" }));

		expect(onOptimize).toHaveBeenCalledWith(
			expect.objectContaining({
				id: "",
				name: "自定义参考",
				prompt: "电影感镜头，镜头更慢",
			}),
			undefined,
		);
	});

	it("sends typed text as extra requirements when a skill pack is selected", () => {
		const onOptimize = vi.fn();
		render(
			<PromptOptimizeControl
				canOptimize
				codexAvailable
				isOptimizing={false}
				items={[skillItem]}
				modelOptions={[]}
				onOptimize={onOptimize}
				onOptimizeAndSubmit={vi.fn()}
				onSelectModel={vi.fn()}
			/>,
		);

		openControl();
		fireEvent.click(screen.getByRole("button", { name: /电影感镜头/ }));
		fireEvent.change(screen.getByRole("textbox", { name: "优化参考或补充要求" }), {
			target: { value: "保留风铃声音" },
		});
		fireEvent.click(screen.getByRole("button", { name: "优化" }));

		expect(onOptimize).toHaveBeenCalledWith(skillItem, "保留风铃声音");
	});

	it("deselects a skill pack when it is clicked again", () => {
		const onOptimize = vi.fn();
		render(
			<PromptOptimizeControl
				canOptimize
				codexAvailable
				isOptimizing={false}
				items={[skillItem]}
				modelOptions={[]}
				onOptimize={onOptimize}
				onOptimizeAndSubmit={vi.fn()}
				onSelectModel={vi.fn()}
			/>,
		);

		openControl();
		const itemButton = screen.getByRole("button", { name: /电影感镜头/ });
		fireEvent.click(itemButton);
		fireEvent.click(itemButton);
		expect(screen.getByText(/未选择技能包/)).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "优化" })).toBeDisabled();
	});

	it("starts with the skill pack the user optimized with last time", () => {
		window.localStorage.setItem(
			"mediago.generation.last-used-models.v1",
			JSON.stringify({ "prompt-pack": skillItem.id }),
		);

		render(
			<PromptOptimizeControl
				canOptimize
				codexAvailable
				isOptimizing={false}
				items={[skillItem]}
				modelOptions={[textModelOption]}
				onOptimize={vi.fn()}
				onOptimizeAndSubmit={vi.fn()}
				onSelectModel={vi.fn()}
			/>,
		);

		openControl();

		expect(screen.getByRole("button", { name: /电影感镜头/ })).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		expect(screen.queryByText(/未选择技能包/)).not.toBeInTheDocument();
	});
});
