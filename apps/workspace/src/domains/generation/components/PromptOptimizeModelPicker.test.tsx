import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PromptOptimizeModelOption } from "@/domains/generation/hooks/usePromptOptimize";
import { PromptOptimizeModelPicker } from "./PromptOptimizeModelPicker";

const option = (
	routeId: string,
	provider: string,
	providerName: string,
	modelLabel: string,
	providerType: "official" | "aggregator" | "local" = "aggregator",
): PromptOptimizeModelOption =>
	({
		family: { id: "family-" + routeId, kind: "text", label: "Family" },
		id: routeId,
		label: `${modelLabel} · ${providerName}`,
		providerName,
		providerType,
		route: {
			configured: true,
			familyId: "family-" + routeId,
			id: routeId,
			kind: "text",
			label: modelLabel,
			model: routeId,
			params: [],
			provider,
			status: "available",
			versionId: "version-" + routeId,
		},
		version: {
			familyId: "family-" + routeId,
			id: "version-" + routeId,
			kind: "text",
			label: modelLabel,
		},
	}) as unknown as PromptOptimizeModelOption;

// 官方 deepseek 和 kittyapi 中转都提供名字里带 deepseek 的模型：左栏必须按 provider
// 分成两组，否则用户看到的就是两个分不清的 deepseek。
const threeTextModels = [
	option("official-flash", "deepseek", "DeepSeek", "DeepSeek V4 Flash Text", "official"),
	option("official-pro", "deepseek", "DeepSeek", "DeepSeek V4 Pro Text", "official"),
	option("kitty-flash", "custom-kittyapi", "kittyapi", "deepseek-v4.1-flash"),
];

describe("PromptOptimizeModelPicker", () => {
	afterEach(() => {
		cleanup();
		window.localStorage.clear();
	});

	it("names the provider on the closed trigger", () => {
		render(
			<PromptOptimizeModelPicker
				selectedOption={threeTextModels[0]}
				options={threeTextModels}
				onSelectRoute={() => {}}
			/>,
		);

		// 不带供应商时，两家中转提供同名模型就无法区分。
		const trigger = screen.getByRole("button", { name: "优化模型" });
		expect(trigger.textContent).toContain("DeepSeek V4 Flash Text");
		expect(trigger.textContent).toContain("DeepSeek");
	});

	it("groups the same model name under separate providers", () => {
		render(
			<PromptOptimizeModelPicker
				selectedOption={threeTextModels[0]}
				options={threeTextModels}
				onSelectRoute={() => {}}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: "优化模型" }));

		expect(screen.getByText("提供商")).toBeTruthy();
		expect(screen.getByText(/^模型/)).toBeTruthy();
		// 官方 2 个模型，中转 1 个，两家分开列。
		expect(screen.getByText("DeepSeek").closest("button")?.textContent).toContain("2");
		expect(screen.getByText("kittyapi").closest("button")?.textContent).toContain("1");
	});

	it("previews the model column of a provider on hover", () => {
		const onSelectRoute = vi.fn();
		render(
			<PromptOptimizeModelPicker
				selectedOption={threeTextModels[0]}
				options={threeTextModels}
				onSelectRoute={onSelectRoute}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: "优化模型" }));
		fireEvent.pointerEnter(screen.getByText("kittyapi").closest("button") as HTMLElement);

		expect(screen.getByText("deepseek-v4.1-flash")).toBeTruthy();
		expect(screen.queryByText("DeepSeek V4 Pro Text")).toBeNull();
		expect(onSelectRoute).not.toHaveBeenCalled();
	});

	it("names the previewed provider above the model column", () => {
		render(
			<PromptOptimizeModelPicker
				selectedOption={threeTextModels[2]}
				options={threeTextModels}
				onSelectRoute={() => {}}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: "优化模型" }));
		// 打开时先对着当前选中的供应商；切到官方这一组后，标题跟着换。
		expect(screen.getByText("模型 · kittyapi")).toBeTruthy();
		fireEvent.pointerEnter(screen.getByText("DeepSeek").closest("button") as HTMLElement);
		expect(screen.getByText("模型 · DeepSeek")).toBeTruthy();
	});

	it("switches the model column when a provider row is clicked and stays open", () => {
		const onSelectRoute = vi.fn();
		render(
			<PromptOptimizeModelPicker
				selectedOption={threeTextModels[0]}
				options={threeTextModels}
				onSelectRoute={onSelectRoute}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: "优化模型" }));
		fireEvent.click(screen.getByText("kittyapi").closest("button") as HTMLElement);

		// 点左栏只换右栏，不选中也不关：选中要点二级菜单里的模型，关闭要点模型或点外面。
		expect(onSelectRoute).not.toHaveBeenCalled();
		expect(screen.getByText("deepseek-v4.1-flash")).toBeTruthy();
		expect(screen.getByText("模型 · kittyapi")).toBeTruthy();

		// 再点右栏那个模型才真正选中并关闭。
		fireEvent.click(screen.getByText("deepseek-v4.1-flash").closest("button") as HTMLElement);
		expect(onSelectRoute).toHaveBeenCalledWith("kitty-flash");
		expect(screen.queryByText("模型 · kittyapi")).toBeNull();
	});

	it("marks the selected provider even while previewing another one", () => {
		render(
			<PromptOptimizeModelPicker
				selectedOption={threeTextModels[0]}
				options={threeTextModels}
				onSelectRoute={() => {}}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: "优化模型" }));
		fireEvent.click(screen.getByText("kittyapi").closest("button") as HTMLElement);

		// 预览别家时，DeepSeek 仍是当前选中的那家，对勾留在它身上。
		expect(screen.getByText("DeepSeek").closest("button")).toHaveAttribute("aria-current", "true");
		expect(screen.getByText("kittyapi").closest("button")).not.toHaveAttribute("aria-current");
	});

	it("reports the chosen route id", () => {
		const onSelectRoute = vi.fn();
		render(
			<PromptOptimizeModelPicker
				selectedOption={threeTextModels[0]}
				options={threeTextModels}
				onSelectRoute={onSelectRoute}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: "优化模型" }));
		fireEvent.click(screen.getByText("DeepSeek V4 Pro Text").closest("button") as HTMLElement);

		expect(onSelectRoute).toHaveBeenCalledWith("official-pro");
	});

	it("offers the current agent as a provider entry when available", () => {
		const onSelectCodex = vi.fn();
		render(
			<PromptOptimizeModelPicker
				codexAvailable
				selectedOption={threeTextModels[0]}
				options={threeTextModels}
				onSelectCodex={onSelectCodex}
				onSelectRoute={() => {}}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: "优化模型" }));
		fireEvent.click(screen.getByText("Codex").closest("button") as HTMLElement);

		expect(onSelectCodex).toHaveBeenCalledTimes(1);
	});

	it("shows the agent as the current choice when no route is selected", () => {
		render(
			<PromptOptimizeModelPicker
				codexAvailable
				selectedOption={null}
				options={threeTextModels}
				onSelectRoute={() => {}}
			/>,
		);

		expect(screen.getByRole("button", { name: "优化模型" }).textContent).toContain("Codex");
	});

	it("falls back to a hint when nothing is selectable", () => {
		render(
			<PromptOptimizeModelPicker selectedOption={null} options={[]} onSelectRoute={() => {}} />,
		);

		expect(screen.getByRole("button", { name: "优化模型" }).textContent).toContain(
			"无可用文本模型",
		);
	});
});
