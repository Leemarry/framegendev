import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DirectorCrowdAddDialog } from "./DirectorCrowdAddDialog";

afterEach(() => {
	cleanup();
});

const mount = () => {
	const onAdd = vi.fn();
	const onClose = vi.fn();
	render(<DirectorCrowdAddDialog onAdd={onAdd} onClose={onClose} />);
	return { onAdd, onClose };
};

describe("添加群众阵列弹层", () => {
	// 上游子菜单直接写「群众 (3x3)」，所以默认就是 3 行 3 列、共 9 人。
	it("默认 3×3，摘要写明人数", () => {
		mount();
		expect(screen.getByRole("dialog", { name: "添加群众阵列" })).toBeTruthy();
		expect(screen.getByText("群众（3x3） · 共 9 人")).toBeTruthy();
	});

	it("改行列后摘要跟着变，添加时带上参数", () => {
		const { onAdd } = mount();
		fireEvent.change(screen.getByLabelText("群众行数"), { target: { value: "2" } });
		fireEvent.change(screen.getByLabelText("群众列数"), { target: { value: "4" } });
		expect(screen.getByText("群众（2x4） · 共 8 人")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "添加" }));
		expect(onAdd).toHaveBeenCalledWith({ rows: 2, columns: 4, spacing: 1.2 });
	});

	it("间距参与提交", () => {
		const { onAdd } = mount();
		fireEvent.change(screen.getByLabelText("群众间距"), { target: { value: "2" } });
		fireEvent.click(screen.getByRole("button", { name: "添加" }));
		expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ spacing: 2 }));
	});

	it("关闭按钮和 Esc 都能收起", () => {
		const { onClose } = mount();
		fireEvent.click(screen.getByRole("button", { name: "关闭添加群众阵列" }));
		expect(onClose).toHaveBeenCalledTimes(1);
		fireEvent.keyDown(document, { key: "Escape" });
		expect(onClose).toHaveBeenCalledTimes(2);
	});
});
