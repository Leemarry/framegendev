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
		expect(screen.getByText("模型")).toBeTruthy();
		// 官方 2 个模型，中转 1 个，两家分开列。
		expect(screen.getByText("DeepSeek").closest("button")?.textContent).toContain("2");
		expect(screen.getByText("kittyapi").closest("button")?.textContent).toContain("1");
	});

	it("switches the model column with the provider", () => {
		render(
			<PromptOptimizeModelPicker
				selectedOption={threeTextModels[0]}
				options={threeTextModels}
				onSelectRoute={() => {}}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: "优化模型" }));
		fireEvent.click(screen.getByText("kittyapi").closest("button") as HTMLElement);

		expect(screen.getByText("deepseek-v4.1-flash")).toBeTruthy();
		expect(screen.queryByText("DeepSeek V4 Pro Text")).toBeNull();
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
