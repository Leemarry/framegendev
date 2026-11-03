import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	DocumentGenerationConnections,
	sectionIdForHeading,
} from "./DocumentGenerationConnections";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

const headingWith = (markup: string) => {
	const wrapper = document.createElement("div");
	wrapper.innerHTML = markup;
	const heading = wrapper.querySelector<HTMLElement>("h2");
	if (!heading) throw new Error("test heading is missing");
	return heading;
};

describe("sectionIdForHeading", () => {
	it("reads the hidden section anchor immediately before an H2", () => {
		const heading = headingWith(
			'<div data-section-id="section_a" data-section-id-anchor></div><h2>宋明珠</h2>',
		);

		expect(sectionIdForHeading(heading)).toBe("section_a");
	});

	it("prefers an existing selection decoration when present", () => {
		const heading = headingWith(
			'<div data-section-id="section_a" data-section-id-anchor></div><h2 data-generation-heading="section_b">宋明珠</h2>',
		);

		expect(sectionIdForHeading(heading)).toBe("section_b");
	});

	it("skips empty paragraphs between the anchor and H2", () => {
		const heading = headingWith(
			'<div data-section-id="section_a" data-section-id-anchor></div><p></p><h2>宋明珠</h2>',
		);

		expect(sectionIdForHeading(heading)).toBe("section_a");
	});

	it("does not cross an unrelated block", () => {
		const heading = headingWith(
			'<div data-section-id="section_a" data-section-id-anchor></div><p>正文</p><h2>宋明珠</h2>',
		);

		expect(sectionIdForHeading(heading)).toBeNull();
	});
});

it("connects an H2 to its card without a selection decoration", async () => {
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
		function (this: HTMLElement) {
			if (this.matches("[data-generation-results-scroll]")) {
				return new DOMRect(700, 0, 300, 800);
			}
			if (this.matches("[data-document-scroll-container]")) {
				return new DOMRect(0, 0, 700, 800);
			}
			if (this.matches("[data-generation-result]")) {
				return new DOMRect(720, 180, 260, 220);
			}
			if (this.matches("h2")) return new DOMRect(120, 200, 420, 40);
			return new DOMRect(0, 0, 1000, 800);
		},
	);

	const Fixture = () => {
		const root = useRef<HTMLDivElement>(null);
		return (
			<div ref={root}>
				<main data-document-scroll-container="">
					<div className="tiptap-content">
						<div data-section-id="section_a" data-section-id-anchor="" />
						<h2>宋明珠</h2>
					</div>
				</main>
				<aside data-generation-results-scroll="">
					<article data-generation-result="section_a" />
				</aside>
				<DocumentGenerationConnections root={root} />
			</div>
		);
	};

	const { container } = render(<Fixture />);
	await waitFor(() =>
		expect(container.querySelectorAll("[data-generation-connections] path")).toHaveLength(1),
	);

	fireEvent.mouseOver(container.querySelector("[data-generation-result]") as HTMLElement);
	await waitFor(() =>
		expect(container.querySelector("[data-generation-connections] path")).toHaveAttribute(
			"stroke-opacity",
			"0.95",
		),
	);
});

const HoverFixture = () => {
	const root = useRef<HTMLDivElement>(null);
	return (
		<div ref={root}>
			<main data-document-scroll-container="">
				<div className="tiptap-content">
					<div data-section-id="section_a" data-section-id-anchor="" />
					<h2>宋明珠</h2>
					<p>正文</p>
					<div data-section-id="section_b" data-section-id-anchor="" />
					<h2>空段落</h2>
				</div>
			</main>
			<aside data-generation-results-scroll="">
				<header>资源栏标题</header>
				<article data-generation-result="section_a" />
				<article data-generation-result="section_b" />
			</aside>
			<DocumentGenerationConnections root={root} />
		</div>
	);
};

const showHoverFixture = async () => {
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
		function (this: HTMLElement) {
			if (this.matches("[data-generation-results-scroll]")) return new DOMRect(700, 0, 300, 800);
			if (this.matches("[data-document-scroll-container]")) return new DOMRect(0, 0, 700, 800);
			if (this.matches("[data-generation-result]")) {
				return new DOMRect(
					720,
					this.dataset.generationResult === "section_a" ? 180 : 500,
					260,
					220,
				);
			}
			if (this.matches("h2"))
				return new DOMRect(120, this.textContent === "宋明珠" ? 200 : 500, 420, 40);
			if (this.matches("p")) return new DOMRect(120, 280, 420, 100);
			return new DOMRect(0, 0, 1000, 800);
		},
	);
	const view = render(<HoverFixture />);
	await waitFor(() => expect(view.container.querySelectorAll("svg path")).toHaveLength(2));
	return view;
};

it("keeps the section label and emphasis across heading, whitespace and body", async () => {
	const { container } = await showHoverFixture();
	const heading = container.querySelector("h2")!;
	const content = container.querySelector(".tiptap-content")!;
	const body = container.querySelector("p")!;
	const path = container.querySelector("svg path")!;
	fireEvent.mouseMove(heading, { clientX: 200, clientY: 220 });
	expect(path).toHaveAttribute("stroke-opacity", "0.95");
	expect(container.querySelector("svg text")).toHaveTextContent("宋明珠");
	fireEvent.mouseOut(heading, { relatedTarget: content });
	fireEvent.mouseMove(content, { clientX: 200, clientY: 260 });
	expect(path).toHaveAttribute("stroke-opacity", "0.95");
	fireEvent.mouseMove(body, { clientX: 200, clientY: 300 });
	expect(path).toHaveAttribute("stroke-opacity", "0.95");
	expect(container.querySelector("svg text")).toHaveTextContent("宋明珠");
});

it("does not attribute panel whitespace to the final empty section", async () => {
	const { container } = await showHoverFixture();
	const heading = container.querySelectorAll("h2")[1];
	fireEvent.mouseOver(heading, { clientX: 200, clientY: 520 });
	fireEvent.mouseOver(container.querySelector("header")!, { clientX: 750, clientY: 20 });
	expect(container.querySelectorAll("svg path")[1]).toHaveAttribute("stroke-opacity", "0.62");
});

it("follows the paired anchors when the user scrolls either container", async () => {
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
		function (this: HTMLElement) {
			if (this.matches("[data-generation-results-scroll]")) return new DOMRect(700, 0, 300, 600);
			if (this.matches("[data-document-scroll-container]")) return new DOMRect(0, 0, 700, 600);
			if (this.matches("h2")) {
				const index = [...document.querySelectorAll("h2")].indexOf(this);
				return new DOMRect(120, index === 0 ? 100 : 300, 420, 40);
			}
			if (this.matches("[data-generation-result]")) {
				const index = [...document.querySelectorAll("[data-generation-result]")].indexOf(this);
				return new DOMRect(720, index === 0 ? 100 : 900, 260, 220);
			}
			return new DOMRect(0, 0, 1000, 800);
		},
	);
	const Fixture = () => {
		const root = useRef<HTMLDivElement>(null);
		return (
			<div ref={root}>
				<main data-document-scroll-container="">
					<div className="tiptap-content">
						<div data-section-id="section_a" data-section-id-anchor="" />
						<h2>A</h2>
						<p>正文 A</p>
						<div data-section-id="section_b" data-section-id-anchor="" />
						<h2>B</h2>
					</div>
				</main>
				<aside data-generation-results-scroll="">
					<article data-generation-result="section_a" />
					<article data-generation-result="section_b" />
				</aside>
				<DocumentGenerationConnections root={root} />
			</div>
		);
	};
	const { container } = render(<Fixture />);
	const editor = container.querySelector("[data-document-scroll-container]") as HTMLElement;
	const list = container.querySelector("[data-generation-results-scroll]") as HTMLElement;
	Object.defineProperties(editor, {
		clientHeight: { configurable: true, value: 600 },
		scrollHeight: { configurable: true, value: 1800 },
	});
	Object.defineProperties(list, {
		clientHeight: { configurable: true, value: 600 },
		scrollHeight: { configurable: true, value: 1800 },
	});

	// 「用户滚动」= 先有滚轮/拖拽手势，再出现 scroll 事件。
	fireEvent.wheel(editor);
	editor.scrollTop = 300;
	fireEvent.scroll(editor);
	await waitFor(() => expect(list.scrollTop).toBeGreaterThan(0));

	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
		function (this: HTMLElement) {
			if (this.matches("[data-generation-results-scroll]")) return new DOMRect(700, 0, 300, 600);
			if (this.matches("[data-document-scroll-container]")) return new DOMRect(0, 0, 700, 600);
			if (this.matches("h2"))
				return new DOMRect(120, this.textContent === "A" ? -500 : 900, 420, 40);
			if (this.matches("[data-generation-result]")) {
				return new DOMRect(
					720,
					this.dataset.generationResult === "section_a" ? -500 : 100,
					260,
					220,
				);
			}
			return new DOMRect(0, 0, 1000, 800);
		},
	);
	fireEvent.wheel(list);
	list.scrollTop = 400;
	fireEvent.scroll(list);
	await waitFor(() => expect(editor.scrollTop).toBeGreaterThan(0));

	fireEvent.wheel(editor);
	editor.scrollTop = 1200;
	fireEvent.scroll(editor);
	await waitFor(() => expect(list.scrollTop).toBe(1200));

	fireEvent.wheel(list);
	list.scrollTop = 0;
	fireEvent.scroll(list);
	await waitFor(() => expect(editor.scrollTop).toBe(0));
});

it("does not drag the panel along with scroll events the editor produced itself", async () => {
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
		function (this: HTMLElement) {
			if (this.matches("[data-generation-results-scroll]")) return new DOMRect(700, 0, 300, 600);
			if (this.matches("[data-document-scroll-container]")) return new DOMRect(0, 0, 700, 600);
			if (this.matches("h2"))
				return new DOMRect(120, this.textContent === "A" ? 100 : 300, 420, 40);
			if (this.matches("[data-generation-result]")) {
				const index = [...document.querySelectorAll("[data-generation-result]")].indexOf(this);
				return new DOMRect(720, index === 0 ? 100 : 900, 260, 220);
			}
			return new DOMRect(0, 0, 1000, 800);
		},
	);
	const Fixture = () => {
		const root = useRef<HTMLDivElement>(null);
		return (
			<div ref={root}>
				<main data-document-scroll-container="">
					<div className="tiptap-content">
						<div data-section-id="section_a" data-section-id-anchor="" />
						<h2>A</h2>
						<p>正文 A</p>
						<div data-section-id="section_b" data-section-id-anchor="" />
						<h2>B</h2>
					</div>
				</main>
				<aside data-generation-results-scroll="">
					<article data-generation-result="section_a" />
					<article data-generation-result="section_b" />
				</aside>
				<DocumentGenerationConnections root={root} />
			</div>
		);
	};
	const { container } = render(<Fixture />);
	const editor = container.querySelector("[data-document-scroll-container]") as HTMLElement;
	const list = container.querySelector("[data-generation-results-scroll]") as HTMLElement;
	Object.defineProperties(editor, {
		clientHeight: { configurable: true, value: 600 },
		scrollHeight: { configurable: true, value: 1800 },
	});
	Object.defineProperties(list, {
		clientHeight: { configurable: true, value: 600 },
		scrollHeight: { configurable: true, value: 1800 },
	});

	// 打字时光标跟随、段落高度变化都会让正文自己滚一下：没有滚轮手势，
	// 就不能把右侧面板一起拖着走（否则两边互相推，整页在闪）。
	editor.scrollTop = 300;
	fireEvent.scroll(editor);
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(list.scrollTop).toBe(0);
});
