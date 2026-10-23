import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDefaultProject, type DirectorProject } from "../model/document";
import { sceneLimits } from "../spec/scene";
import { DirectorCameraPanel } from "./DirectorCameraPanel";

afterEach(() => {
	cleanup();
});

const emitted = (onChange: { mock: { calls: unknown[][] } }, index = 0): DirectorProject => {
	const call = onChange.mock.calls[index];
	if (!call) throw new Error(`onChange 第 ${index + 1} 次没有调用`);
	return call[0] as DirectorProject;
};

const mount = (project: DirectorProject = createDefaultProject()) => {
	const onChange = vi.fn();
	render(<DirectorCameraPanel project={project} onChange={onChange} />);
	return { project, onChange, cameraId: project.cameras[0]?.id ?? "" };
};

describe("机位面板", () => {
	it("列出机位，当前机位有标记且没有「设为当前」", () => {
		const { project } = mount();
		expect(screen.getByText(project.cameras[0]?.name ?? "")).toBeTruthy();
		expect(screen.getByRole("combobox", { name: "切换机位" })).toHaveProperty(
			"value",
			project.activeCameraId,
		);
		expect(screen.queryByRole("button", { name: "设为当前" })).toBeNull();
	});

	it("添加机位后机位数加一，新机位成为当前", () => {
		const { onChange } = mount();
		fireEvent.click(screen.getByRole("button", { name: "添加机位" }));
		const next = emitted(onChange);
		expect(next.cameras).toHaveLength(2);
		expect(next.activeCameraId).toBe(next.cameras[1]?.id);
	});

	it("视野滑杆按限位写入 FOV", () => {
		const { onChange, cameraId } = mount();
		fireEvent.change(screen.getByLabelText(`${cameraId} 机位 FOV 滑杆`), {
			target: { value: String(sceneLimits.cameraFov.max) },
		});
		expect(emitted(onChange).cameras[0]?.fov).toBe(sceneLimits.cameraFov.max);
	});

	it("改名写回机位名称", () => {
		const { onChange, cameraId } = mount();
		fireEvent.change(screen.getByLabelText(`${cameraId} 名称`), { target: { value: "主机位" } });
		expect(emitted(onChange).cameras[0]?.name).toBe("主机位");
	});

	it("注视目标下拉可以切到某个对象，也可以回手动坐标", () => {
		const { onChange, cameraId } = mount();
		// 下拉里选对象 = 一次写入 targetMode + targetObjectId，不再分两步。
		fireEvent.change(screen.getByLabelText(`${cameraId} 注视目标模式`), {
			target: { value: "object:char_default_a" },
		});
		const next = emitted(onChange);
		expect(next.cameras[0]?.targetMode).toBe("object");
		expect(next.cameras[0]?.targetObjectId).toBe("char_default_a");

		cleanup();
		const project = createDefaultProject();
		const second = vi.fn();
		render(
			<DirectorCameraPanel
				project={{
					...project,
					cameras: project.cameras.map((camera) => ({ ...camera, targetMode: "object" as const })),
				}}
				onChange={second}
			/>,
		);
		fireEvent.change(screen.getByLabelText(`${cameraId} 注视目标模式`), {
			target: { value: "manual" },
		});
		expect(emitted(second).cameras[0]?.targetMode).toBe("manual");
	});

	it("手动注视时改注视点某一轴，其余轴保持不变", () => {
		const { onChange, cameraId, project } = mount();
		const before = project.cameras[0]?.target ?? [0, 0, 0];
		fireEvent.change(screen.getByLabelText(`${cameraId} 注视点 Y`), { target: { value: "2" } });
		const after = emitted(onChange).cameras[0]?.target ?? [0, 0, 0];
		expect(after[1]).toBe(2);
		expect(after[0]).toBe(before[0]);
		expect(after[2]).toBe(before[2]);
	});

	it("改机位位置只动对应轴", () => {
		const { onChange, cameraId, project } = mount();
		const before = project.cameras[0]?.transform.position ?? [0, 0, 0];
		fireEvent.change(screen.getByLabelText(`${cameraId} 机位位置 X`), { target: { value: "3" } });
		const after = emitted(onChange).cameras[0]?.transform.position ?? [0, 0, 0];
		expect(after[0]).toBe(3);
		expect(after[1]).toBe(before[1]);
	});

	it("只有一台机位时删除按钮禁用；两台时可删", () => {
		mount();
		expect(screen.getByRole("button", { name: "删除机位" })).toHaveProperty("disabled", true);

		cleanup();
		const project = createDefaultProject();
		const extra = { ...project.cameras[0]!, id: "cam_2", name: "机位2" };
		const onChange = vi.fn();
		render(
			<DirectorCameraPanel
				project={{ ...project, cameras: [...project.cameras, extra] }}
				onChange={onChange}
			/>,
		);
		const buttons = screen.getAllByRole("button", { name: "删除机位" });
		expect(buttons[0]).toHaveProperty("disabled", false);
		fireEvent.click(buttons[0]);
		expect(emitted(onChange).cameras).toHaveLength(1);
	});
});

describe("机位变换", () => {
	it("机位旋转逐轴写回，其它轴不动", () => {
		const { onChange, cameraId } = mount();
		fireEvent.change(screen.getByLabelText(`${cameraId} 机位旋转 Y`), { target: { value: "45" } });
		const next = emitted(onChange);
		expect(next.cameras[0]?.transform.rotation).toEqual([0, 45, 0]);
		expect(next.cameras[0]?.transform.position).toEqual(
			createDefaultProject().cameras[0]?.transform.position,
		);
	});

	it("机位位置逐轴写回", () => {
		const { onChange, cameraId } = mount();
		fireEvent.change(screen.getByLabelText(`${cameraId} 机位位置 X`), { target: { value: "2.5" } });
		expect(emitted(onChange).cameras[0]?.transform.position[0]).toBe(2.5);
	});
});

describe("机位面板页签", () => {
	it("有「属性 / 摄像机截图」两页，默认在属性页", () => {
		mount();
		const tabs = screen.getAllByRole("tab");
		expect(tabs.map((tab) => tab.textContent)).toEqual(["属性", "摄像机截图"]);
		expect(screen.getByRole("tab", { name: "属性" }).getAttribute("aria-selected")).toBe("true");
	});

	it("截图页没有截图时给出空态", () => {
		mount();
		fireEvent.click(screen.getByRole("tab", { name: "摄像机截图" }));
		expect(screen.getByText("暂无摄像机截图")).toBeTruthy();
		expect(screen.getByRole("button", { name: "清空全部" }).hasAttribute("disabled")).toBe(true);
	});

	it("截图页列出会话里拍下的图，清空全部会回调", () => {
		const onClearShots = vi.fn();
		const shots = [{ name: "机位1-截图01", dataUrl: "data:image/png;base64,AAA" }];
		render(
			<DirectorCameraPanel
				project={createDefaultProject()}
				onChange={vi.fn()}
				shots={shots}
				onClearShots={onClearShots}
			/>,
		);
		fireEvent.click(screen.getByRole("tab", { name: "摄像机截图" }));
		expect(screen.getByText("相机截图列表")).toBeTruthy();
		expect(screen.getByAltText("机位1-截图01")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "清空全部" }));
		expect(onClearShots).toHaveBeenCalledTimes(1);
	});
});
