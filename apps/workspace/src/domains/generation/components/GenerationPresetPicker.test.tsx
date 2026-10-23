import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GenerationPresetPicker } from "./GenerationPresetPicker";

afterEach(cleanup);

describe("GenerationPresetPicker", () => {
	it("applies an available preset and disables unavailable ones", () => {
		const onApply = vi.fn();
		render(
			<GenerationPresetPicker
				canSave
				presets={[
					{ id: "a", name: "快速草图", routeId: "r1", params: {}, createdAt: "", available: true },
					{ id: "b", name: "旧预设", routeId: "r2", params: {}, createdAt: "", available: false },
				]}
				onApply={onApply}
				onDelete={vi.fn()}
				onSave={vi.fn()}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "生成预设" }));
		expect(screen.getByRole("button", { name: /^旧预设/ })).toBeDisabled();
		expect(screen.getByText("预设不可用")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: /^快速草图$/ }));
		expect(onApply).toHaveBeenCalledWith("a");
	});
	it("saves the current settings under a name", () => {
		const onSave = vi.fn();
		render(
			<GenerationPresetPicker
				canSave
				presets={[]}
				onApply={vi.fn()}
				onDelete={vi.fn()}
				onSave={onSave}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "生成预设" }));
		fireEvent.change(screen.getByLabelText("预设名称"), { target: { value: "我的预设" } });
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		expect(onSave).toHaveBeenCalledWith("我的预设");
	});
});
