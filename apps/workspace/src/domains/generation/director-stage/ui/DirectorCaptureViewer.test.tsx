import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { DirectorCaptureShot } from "./DirectorStageShell";
import { DirectorCaptureViewer } from "./DirectorCaptureViewer";

afterEach(() => {
	cleanup();
});

const shots: DirectorCaptureShot[] = [
	{ name: "机位1-截图01", dataUrl: "data:image/png;base64,AAA" },
	{ name: "机位1-截图02", dataUrl: "data:image/png;base64,BBB" },
];

const mount = (onSave = vi.fn(), onClose = vi.fn()) => {
	render(<DirectorCaptureViewer shots={shots} onSave={onSave} onClose={onClose} />);
	return { onSave, onClose };
};

describe("截图查看器", () => {
	it("单张截图直接进入大图并能返回批量操作列表", () => {
		render(<DirectorCaptureViewer shots={[shots[0]!]} onSave={vi.fn()} onClose={vi.fn()} />);
		expect(screen.getByRole("button", { name: "放大图片" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "返回列表" }));
		expect(screen.getByRole("button", { name: "删除截图 机位1-截图01" })).toBeTruthy();
	});
	it("没有截图时不渲染", () => {
		const { container } = render(
			<DirectorCaptureViewer shots={[]} onSave={vi.fn()} onClose={vi.fn()} />,
		);
		expect(container.firstElementChild).toBeNull();
	});

	it("按张数展示缩略图与文件名", () => {
		mount();
		expect(screen.getByText("截图预览（2 张）")).toBeTruthy();
		expect(screen.getByAltText("机位1-截图01")).toBeTruthy();
		expect(screen.getByAltText("机位1-截图02")).toBeTruthy();
	});

	it("发送与关闭各自回调", () => {
		const { onSave, onClose } = mount();
		fireEvent.click(screen.getByRole("button", { name: "发送到画布" }));
		expect(onSave).toHaveBeenCalledTimes(1);
		expect(onSave.mock.calls[0]?.[0]).toHaveLength(2);
		fireEvent.click(screen.getByRole("button", { name: "关闭" }));
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it("查看大图后能放大、缩小并返回列表", () => {
		mount();
		fireEvent.click(screen.getByRole("button", { name: "查看截图 机位1-截图01" }));
		expect(screen.getByText("1×")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "放大图片" }));
		expect(screen.getByText("1.5×")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "放大图片" }));
		expect(screen.getByText("2×")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "缩小图片" }));
		expect(screen.getByText("1.5×")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "返回列表" }));
		expect(screen.getByText("截图预览（2 张）")).toBeTruthy();
	});

	it("删除单张只影响这一张，其余仍可发送", () => {
		const { onSave } = mount();
		fireEvent.click(screen.getByRole("button", { name: "删除截图 机位1-截图01" }));
		expect(screen.getByText("截图预览（1 张）")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "发送到画布" }));
		expect(onSave.mock.calls[0]?.[0]).toEqual([shots[1]]);
	});

	it("单张直接发送后从列表移除", () => {
		const { onSave } = mount();
		fireEvent.click(screen.getByRole("button", { name: "发送到画布 机位1-截图02" }));
		expect(onSave.mock.calls[0]?.[0]).toEqual([shots[1]]);
		expect(screen.getByText("截图预览（1 张）")).toBeTruthy();
	});

	it("清空全部之后查看器收起", () => {
		mount();
		fireEvent.click(screen.getByRole("button", { name: "清空全部" }));
		expect(screen.queryByText(/截图预览/)).toBeNull();
		expect(screen.queryByRole("button", { name: "发送到画布" })).toBeNull();
	});

	it("下载图片会创建一个带文件名的链接", () => {
		const clicks: string[] = [];
		const original = HTMLAnchorElement.prototype.click;
		HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) {
			clicks.push(this.download);
		};
		try {
			mount();
			fireEvent.click(screen.getByRole("button", { name: "下载图片 机位1-截图01" }));
		} finally {
			HTMLAnchorElement.prototype.click = original;
		}
		expect(clicks).toEqual(["机位1-截图01.png"]);
	});
});
