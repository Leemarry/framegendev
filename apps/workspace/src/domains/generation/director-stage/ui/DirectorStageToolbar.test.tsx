import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { aspectPresets } from "../spec/scene";
import { DirectorStageToolbar } from "./DirectorStageToolbar";

afterEach(() => {
	cleanup();
});

const mount = (overrides: Partial<Parameters<typeof DirectorStageToolbar>[0]> = {}) => {
	const props = {
		bodyType: "mannequin" as const,
		onBodyTypeChange: vi.fn(),
		onAddCharacter: vi.fn(),
		onAddCrowd: vi.fn(),
		onAddGeometry: vi.fn(),
		onAddCamera: vi.fn(),
		onOpenModelLibrary: vi.fn(),
		aspectId: "auto",
		onAspectChange: vi.fn(),
		guides: true,
		onGuidesChange: vi.fn(),
		canCapture: true,
		onCapture: vi.fn(),
		...overrides,
	};
	render(<DirectorStageToolbar {...props} />);
	return props;
};

describe("导演台工具栏", () => {
	it("变换模式与时间轴开关使用各自回调", () => {
		const onTransformModeChange = vi.fn();
		const onTimelineToggle = vi.fn();
		mount({
			transformMode: "translate",
			onTransformModeChange,
			timelineOpen: false,
			onTimelineToggle,
		});
		fireEvent.click(screen.getByRole("button", { name: "旋转" }));
		expect(onTransformModeChange).toHaveBeenCalledWith("rotate");
		fireEvent.click(screen.getByRole("button", { name: "时间轴" }));
		expect(onTimelineToggle).toHaveBeenCalledTimes(1);
		expect(onTransformModeChange).toHaveBeenCalledTimes(1);
	});
	it("全部画幅预设都在，点击回传预设 id", () => {
		const props = mount();
		fireEvent.click(screen.getByRole("button", { name: "选择画幅比例" }));
		for (const preset of aspectPresets) {
			expect(screen.getByRole("menuitemradio", { name: preset.label })).toBeTruthy();
		}
		fireEvent.click(screen.getByRole("menuitemradio", { name: "16:9" }));
		expect(props.onAspectChange).toHaveBeenCalledWith("16:9");
	});

	it("九宫格辅助线开关是 role=switch 并回传取反值", () => {
		const props = mount();
		const toggle = screen.getByRole("switch", { name: "九宫格辅助线" });
		expect(toggle.getAttribute("aria-checked")).toBe("true");
		fireEvent.click(toggle);
		expect(props.onGuidesChange).toHaveBeenCalledWith(false);
	});

	it("三档截图按钮在视口未就绪时全部禁用", () => {
		mount({ canCapture: false });
		for (const name of ["当前视角截图", "四方位截图", "十二方位截图"]) {
			expect(screen.getByRole("button", { name })).toHaveProperty("disabled", true);
		}
	});

	it("三档截图分别回传对应预设", () => {
		const props = mount();
		fireEvent.click(screen.getByRole("button", { name: "当前视角截图" }));
		fireEvent.click(screen.getByRole("button", { name: "四方位截图" }));
		fireEvent.click(screen.getByRole("button", { name: "十二方位截图" }));
		expect(vi.mocked(props.onCapture).mock.calls).toEqual([["current"], ["four"], ["twelve"]]);
	});
});

describe("视口工具条的新增入口", () => {
	it("点「添加角色」回传一次", () => {
		const props = mount();
		fireEvent.click(screen.getByRole("button", { name: "添加角色" }));
		expect(props.onAddCharacter).toHaveBeenCalledTimes(1);
	});

	it("体型下拉列出全部 8 种素体", () => {
		mount();
		fireEvent.click(screen.getByRole("button", { name: "选择角色体型" }));
		const menu = screen.getByRole("menu", { name: "选择角色体型" });
		expect(menu.querySelectorAll("[role=menuitem]")).toHaveLength(8);
		expect(screen.getByRole("menuitem", { name: "女性素体" })).toBeTruthy();
	});

	it("选体型回传该体型并收起菜单", () => {
		const props = mount();
		fireEvent.click(screen.getByRole("button", { name: "选择角色体型" }));
		fireEvent.click(screen.getByRole("menuitem", { name: "女性素体" }));
		expect(props.onBodyTypeChange).toHaveBeenCalledWith("female");
		expect(screen.queryByRole("menu", { name: "选择角色体型" })).toBeNull();
	});

	it("群众、道具、机位、模型库各自回传", () => {
		const props = mount();
		fireEvent.click(screen.getByRole("button", { name: "添加群众" }));
		fireEvent.click(screen.getByRole("button", { name: "添加道具" }));
		fireEvent.click(screen.getByRole("menuitem", { name: "球体" }));
		fireEvent.click(screen.getByRole("button", { name: "添加机位" }));
		fireEvent.click(screen.getByRole("button", { name: "模型库" }));
		expect(props.onAddCrowd).toHaveBeenCalledTimes(1);
		expect(props.onAddGeometry).toHaveBeenCalledWith("sphere");
		expect(props.onAddCamera).toHaveBeenCalledTimes(1);
		expect(props.onOpenModelLibrary).toHaveBeenCalledTimes(1);
	});
});
