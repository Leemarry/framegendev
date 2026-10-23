import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DirectorStageFramingOverlay } from "./DirectorStageFramingOverlay";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

const frameOf = (container: HTMLElement) =>
	container.querySelector<HTMLElement>(".ds-aspect-frame");

/** 造一个 `getBoundingClientRect` 的返回值；jsdom 默认全 0，量不出画幅位置。 */
const rect = (left: number, top: number, right: number, bottom: number) => ({
	x: left,
	y: top,
	left,
	top,
	right,
	bottom,
	width: right - left,
	height: bottom - top,
	toJSON: () => ({}),
});

beforeEach(() => {
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
		if (this.classList.contains("ds-aspect-overlay")) return rect(0, 70, 1600, 1000);
		if (this.classList.contains("ds-aspect-fit")) return rect(260, 110, 1260, 874);
		return rect(0, 0, 0, 0);
	});
});

describe("取景辅助", () => {
	it("自动画幅不画框", () => {
		const { container } = render(<DirectorStageFramingOverlay aspect={null} guides />);
		expect(container.firstElementChild).toBeNull();
	});

	it("给定画幅时按比例画框", () => {
		const { container } = render(<DirectorStageFramingOverlay aspect={16 / 9} guides={false} />);
		const frame = frameOf(container);
		// jsdom 会把 `aspect-ratio` 规范化成 `<ratio> / 1`，这里只校验比例数值。
		expect(frame?.style.aspectRatio).toContain(String(16 / 9));
		// 限制在双侧栏与工具条之间，不能铺到侧栏背后。
		expect(frame?.style.width).toBe("1000px");
		expect(frame?.style.height).toBe("562.5px");
		expect(frame?.style.left).toBe("260px");
	});

	it("竖画幅按高度铺满", () => {
		const { container } = render(<DirectorStageFramingOverlay aspect={9 / 16} guides={false} />);
		expect(frameOf(container)?.style.height).toBe("764px");
		expect(frameOf(container)?.style.width).toBe("429.75px");
	});

	it("开启构图线时画四条辅助线", () => {
		const { container } = render(<DirectorStageFramingOverlay aspect={1} guides />);
		expect(frameOf(container)?.querySelectorAll("span")).toHaveLength(4);
	});

	it("关闭构图线时不画辅助线", () => {
		const { container } = render(<DirectorStageFramingOverlay aspect={1} guides={false} />);
		expect(frameOf(container)?.querySelectorAll("span")).toHaveLength(0);
	});

	it("按画幅框实测偏移给遮罩挖洞", () => {
		const original = Element.prototype.getBoundingClientRect;
		// 视口 800×600，画幅框在 (100,50)-(700,550)：四边应留 50/100/50/100。
		Element.prototype.getBoundingClientRect = function (this: Element) {
			if (this.classList.contains("ds-aspect-overlay")) return rect(0, 0, 800, 600);
			if (this.classList.contains("ds-aspect-fit")) return rect(100, 50, 700, 550);
			return rect(0, 0, 0, 0);
		};
		try {
			const { container } = render(<DirectorStageFramingOverlay aspect={6 / 5} guides={false} />);
			const veil = container.querySelector<HTMLElement>(".ds-aspect-veil");
			expect(veil).toBeTruthy();
			expect(veil?.style.paddingTop).toBe("50px");
			expect(veil?.style.paddingRight).toBe("100px");
			expect(veil?.style.paddingBottom).toBe("50px");
			expect(veil?.style.paddingLeft).toBe("100px");
		} finally {
			Element.prototype.getBoundingClientRect = original;
		}
	});

	it("量不出尺寸时不挂遮罩，避免整屏被盖住", () => {
		vi.mocked(Element.prototype.getBoundingClientRect).mockReturnValue(rect(0, 0, 0, 0));
		const { container } = render(<DirectorStageFramingOverlay aspect={16 / 9} guides={false} />);
		expect(container.querySelector(".ds-aspect-veil")).toBeNull();
	});
});
