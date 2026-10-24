import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
					{ available: true, id: "a", name: "快速草图" },
					{ available: false, id: "b", name: "旧预设" },
				]}
				onApply={onApply}
				onDelete={vi.fn()}
				onSave={vi.fn()}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "生成预设" }));
		expect(screen.getByRole("button", { name: "应用预设 旧预设" })).toBeDisabled();
		expect(screen.getByText("预设不可用")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "应用预设 快速草图" }));
		expect(onApply).toHaveBeenCalledWith("a");
	});
	it("saves the current settings under a name and prefills the name on apply", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		const onApply = vi.fn();
		render(
			<GenerationPresetPicker
				canSave
				presets={[{ available: true, id: "a", name: "我的预设" }]}
				onApply={onApply}
				onDelete={vi.fn()}
				onSave={onSave}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "生成预设" }));
		fireEvent.click(screen.getByRole("button", { name: "应用预设 我的预设" }));
		expect(onApply).toHaveBeenCalledWith("a");
		// 应用后名称回填，再次保存即更新同一条预设。
		fireEvent.click(screen.getByRole("button", { name: "生成预设" }));
		expect(screen.getByLabelText("预设名称")).toHaveValue("我的预设");
		fireEvent.change(screen.getByLabelText("预设名称"), { target: { value: "另一个名字" } });
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() => expect(onSave).toHaveBeenCalledWith("另一个名字"));
	});
	it("shows the error when saving fails", async () => {
		const onSave = vi.fn().mockRejectedValue(new Error("保存预设失败"));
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
		fireEvent.change(screen.getByLabelText("预设名称"), { target: { value: "失败预设" } });
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		expect(await screen.findByRole("alert")).toHaveTextContent("保存预设失败");
	});
});
