import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDefaultProject, type DirectorProject } from "../model/document";
import { DirectorScenePanel } from "./DirectorScenePanel";

afterEach(() => {
	cleanup();
});

const mount = () => {
	const project = createDefaultProject();
	const onChange = vi.fn();
	render(<DirectorScenePanel project={project} onChange={onChange} />);
	return { project, onChange };
};

/** 取第 n 次 onChange 回传的项目；缺失就让测试直接失败，而不是静默通过。 */
const emitted = (onChange: { mock: { calls: unknown[][] } }, index: number): DirectorProject => {
	const call = onChange.mock.calls[index];
	if (!call) throw new Error(`onChange 第 ${index + 1} 次没有调用`);
	return call[0] as DirectorProject;
};

describe("场景属性面板", () => {
	it("场景自身平移、旋转、缩放都写进 scene", () => {
		const { onChange } = mount();
		fireEvent.change(screen.getByLabelText("场景平移 X"), { target: { value: "1.5" } });
		expect(emitted(onChange, 0).scene.position[0]).toBe(1.5);

		fireEvent.change(screen.getByLabelText("场景旋转 Y"), { target: { value: "45" } });
		expect(emitted(onChange, 1).scene.rotation[1]).toBe(45);

		fireEvent.change(screen.getByLabelText("场景缩放滑杆"), { target: { value: "2" } });
		expect(emitted(onChange, 2).scene.scale).toBe(2);
	});

	it("场景开关与滑杆写入 scene", () => {
		const { onChange } = mount();
		fireEvent.click(screen.getByRole("switch", { name: "网格吸附" }));
		expect(emitted(onChange, 0).scene.snapToGrid).toBe(true);

		fireEvent.change(screen.getByLabelText("地面高度滑杆"), { target: { value: "2" } });
		expect(emitted(onChange, 1).scene.groundHeight).toBe(2);
	});

	it("天空颜色有取色器与 HEX 两个入口，都写同一个值", () => {
		const { onChange } = mount();
		fireEvent.change(screen.getByLabelText("天空颜色"), { target: { value: "#102030" } });
		expect(emitted(onChange, 0).scene.backgroundColor).toBe("#102030");

		fireEvent.change(screen.getByLabelText("天空颜色 HEX"), { target: { value: "#405060" } });
		expect(emitted(onChange, 1).scene.backgroundColor).toBe("#405060");
	});

	it("地面高度越界被夹到限位内", () => {
		const { onChange } = mount();
		fireEvent.change(screen.getByLabelText("地面高度滑杆"), { target: { value: "99" } });
		expect(emitted(onChange, 0).scene.groundHeight).toBe(5);
	});
});
