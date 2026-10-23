import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DirectorTopBar } from "./DirectorTopBar";

afterEach(cleanup);

describe("导演台顶栏", () => {
	const mount = (view: "director" | "camera") => {
		const onViewChange = vi.fn();
		render(<DirectorTopBar view={view} onViewChange={onViewChange} />);
		return { onViewChange };
	};

	it("标题就是「3D导演台」", () => {
		mount("director");
		expect(screen.getByRole("heading", { name: "3D导演台" })).toBeTruthy();
	});

	it("两个视角按钮，当前视角按下", () => {
		mount("director");
		const group = screen.getByRole("group", { name: "视角切换" });
		const buttons = group.querySelectorAll("button");
		expect(buttons).toHaveLength(2);
		expect(screen.getByRole("button", { name: "导演视角" }).getAttribute("aria-pressed")).toBe(
			"true",
		);
		expect(screen.getByRole("button", { name: "机位视角" }).getAttribute("aria-pressed")).toBe(
			"false",
		);
	});

	it("点另一个视角回传该视角", () => {
		const { onViewChange } = mount("director");
		fireEvent.click(screen.getByRole("button", { name: "机位视角" }));
		expect(onViewChange).toHaveBeenCalledWith("camera");
	});

	it("右侧动作插槽能渲染传入内容", () => {
		render(<DirectorTopBar view="camera" onViewChange={vi.fn()} actions={<span>动作</span>} />);
		expect(screen.getByText("动作")).toBeTruthy();
	});
});
