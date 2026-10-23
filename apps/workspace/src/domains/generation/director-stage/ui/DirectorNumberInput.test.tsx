import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DirectorStageSlider } from "./DirectorStageSlider";

afterEach(cleanup);

it("数值和滑杆写同一通道，清空编辑不覆盖数据，失焦恢复当前值", () => {
	const onChange = vi.fn();
	render(
		<DirectorStageSlider
			label="缩放"
			ariaLabel="缩放滑杆"
			value={1}
			range={{ min: 0.2, max: 3, step: 0.1 }}
			onChange={onChange}
		/>,
	);
	const input = screen.getByRole("spinbutton", { name: "缩放" });
	fireEvent.change(input, { target: { value: "" } });
	expect(onChange).not.toHaveBeenCalled();
	fireEvent.blur(input);
	expect((input as HTMLInputElement).valueAsNumber).toBe(1);
	fireEvent.change(input, { target: { value: "9" } });
	expect(onChange).toHaveBeenLastCalledWith(3);
	fireEvent.change(input, { target: { value: "-1" } });
	expect(onChange).toHaveBeenLastCalledWith(0.2);
	fireEvent.change(screen.getByRole("slider", { name: "缩放滑杆" }), { target: { value: "2.4" } });
	expect(onChange).toHaveBeenLastCalledWith(2.4);
});
