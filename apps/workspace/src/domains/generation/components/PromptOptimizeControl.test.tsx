import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PromptOptimizeModelOption } from "@/domains/generation/hooks/usePromptOptimize";
import { PromptOptimizeControl } from "./PromptOptimizeControl";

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
	afterEach(cleanup);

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

		// 两栏结构：先点供应商，再点该供应商下的模型。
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
});
