import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DocumentFindBar } from "./DocumentFindBar";

afterEach(cleanup);

describe("DocumentFindBar", () => {
	it("shows match position and supports next, previous and escape", () => {
		const onNext = vi.fn();
		const onPrevious = vi.fn();
		const onClose = vi.fn();
		render(
			<DocumentFindBar
				count={3}
				position={1}
				query="场景"
				onClose={onClose}
				onNext={onNext}
				onPrevious={onPrevious}
				onQueryChange={vi.fn()}
			/>,
		);
		expect(screen.getByText("第 2 个匹配共 3 个")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "下一个匹配" }));
		expect(onNext).toHaveBeenCalledOnce();
		fireEvent.keyDown(screen.getByLabelText("查找正文"), { key: "Enter", shiftKey: true });
		expect(onPrevious).toHaveBeenCalledOnce();
		fireEvent.keyDown(screen.getByLabelText("查找正文"), { key: "Escape" });
		expect(onClose).toHaveBeenCalledOnce();
	});
	it("shows an explicit empty result", () => {
		render(
			<DocumentFindBar
				count={0}
				position={0}
				query="不存在"
				onClose={vi.fn()}
				onNext={vi.fn()}
				onPrevious={vi.fn()}
				onQueryChange={vi.fn()}
			/>,
		);
		expect(screen.getByText("没有匹配结果")).toBeTruthy();
	});
});
