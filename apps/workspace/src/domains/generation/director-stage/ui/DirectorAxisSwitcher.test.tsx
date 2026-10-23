import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DirectorAxisSwitcher } from "./DirectorAxisSwitcher";

afterEach(() => {
	cleanup();
});

describe("六向坐标切换", () => {
	it("三个轴各有正向与反向按钮", () => {
		render(<DirectorAxisSwitcher onSelect={vi.fn()} />);
		for (const axis of ["X", "Y", "Z"]) {
			expect(screen.getByRole("button", { name: `切换到 ${axis} 正向视图` })).toBeTruthy();
			expect(screen.getByRole("button", { name: `切换到 ${axis} 反向视图` })).toBeTruthy();
		}
		expect(screen.getByRole("group", { name: "坐标轴视角" })).toBeTruthy();
	});

	it("点击回传轴向与方向", () => {
		const onSelect = vi.fn();
		render(<DirectorAxisSwitcher onSelect={onSelect} />);
		fireEvent.click(screen.getByRole("button", { name: "切换到 Y 反向视图" }));
		expect(onSelect).toHaveBeenCalledWith("y", -1);
		fireEvent.click(screen.getByRole("button", { name: "切换到 Z 正向视图" }));
		expect(onSelect).toHaveBeenLastCalledWith("z", 1);
	});

	it("拖动坐标球按度数回传转向", () => {
		const onOrbit = vi.fn();
		render(<DirectorAxisSwitcher onSelect={vi.fn()} onOrbit={onOrbit} />);
		const cube = screen.getByRole("group", { name: "坐标轴视角" });
		fireEvent.pointerDown(cube, { pointerId: 1, clientX: 10, clientY: 10 });
		fireEvent.pointerMove(cube, { pointerId: 1, clientX: 20, clientY: 14 });
		expect(onOrbit).toHaveBeenCalledWith(9, 3.6);
		fireEvent.pointerUp(cube, { pointerId: 1 });
	});
});
