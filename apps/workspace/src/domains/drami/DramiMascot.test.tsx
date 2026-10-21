import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultPetId } from "./pets/registry";
import { useDramiPetStore } from "./store";
import { DramiMascot } from "./DramiMascot";

const mediaQueryList = (matches: boolean) =>
	({
		matches,
		media: "(prefers-reduced-motion: reduce)",
		onchange: null,
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
		addListener: vi.fn(),
		removeListener: vi.fn(),
		dispatchEvent: vi.fn(),
	}) as unknown as MediaQueryList;

// jsdom 不提供 matchMedia，这里按需注入，模拟系统「减少动态效果」设置。
const stubMatchMedia = (matches: boolean) => {
	Object.defineProperty(window, "matchMedia", {
		configurable: true,
		writable: true,
		value: vi.fn(() => mediaQueryList(matches)),
	});
};

describe("DramiMascot", () => {
	beforeEach(() => {
		useDramiPetStore.setState({ activePetId: defaultPetId, importedPets: [] });
	});

	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
		Reflect.deleteProperty(window, "matchMedia");
	});

	it("renders the active pet in the requested pose", () => {
		const { container } = render(<DramiMascot pose="success" />);
		const root = container.querySelector("[data-drami-pet]");
		expect(root?.getAttribute("data-drami-pet")).toBe("nomi");
		expect(root?.getAttribute("data-drami-pose")).toBe("success");
		expect(container.querySelector('[data-drami-eyes="happy"]')).not.toBeNull();
	});

	it("falls back to 执行 while working and 静候 otherwise", () => {
		const working = render(<DramiMascot working />);
		expect(
			working.container.querySelector("[data-drami-pet]")?.getAttribute("data-drami-pose"),
		).toBe("working");
		cleanup();
		const idle = render(<DramiMascot />);
		expect(idle.container.querySelector("[data-drami-pet]")?.getAttribute("data-drami-pose")).toBe(
			"idle",
		);
	});

	it("can preview a specific pet", () => {
		const { container } = render(<DramiMascot petId="kiki" pose="error" />);
		expect(container.querySelector("[data-drami-pet]")?.getAttribute("data-drami-pet")).toBe(
			"kiki",
		);
		expect(container.querySelector('[data-drami-eyes="shock"]')).not.toBeNull();
	});

	it("stays on the static frame when the user prefers reduced motion", () => {
		stubMatchMedia(true);
		const { container } = render(<DramiMascot pose="working" />);
		const root = container.querySelector("[data-drami-pet]");
		expect(root?.getAttribute("data-drami-motion")).toBe("static");
	});

	it("pauses the animation when asked to", () => {
		stubMatchMedia(false);
		const { container } = render(<DramiMascot paused pose="thinking" />);
		expect(container.querySelector("[data-drami-pet]")?.getAttribute("data-drami-motion")).toBe(
			"static",
		);
	});
});
