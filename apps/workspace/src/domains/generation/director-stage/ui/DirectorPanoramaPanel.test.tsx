import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { DirectorWorkflowPanorama } from "../../lib/director-panorama";
import { createDefaultProject, type DirectorProject } from "../model/document";
import { DirectorPanoramaPanel } from "./DirectorPanoramaPanel";

afterEach(() => {
	cleanup();
});

const pano = (overrides: Partial<DirectorWorkflowPanorama> = {}): DirectorWorkflowPanorama => ({
	edgeId: "e1",
	sourceNodeId: "img",
	url: "/pano.png",
	fileName: "全景参考.png",
	projection: "equirectangular",
	...overrides,
});

const mount = (
	project: DirectorProject = createDefaultProject(),
	workflowPanoramas: DirectorWorkflowPanorama[] = [],
) => {
	const onChange = vi.fn();
	const onRemoveWorkflowPanorama = vi.fn();
	render(
		<DirectorPanoramaPanel
			project={project}
			onChange={onChange}
			workflowPanoramas={workflowPanoramas}
			onRemoveWorkflowPanorama={onRemoveWorkflowPanorama}
		/>,
	);
	return { project, onChange, onRemoveWorkflowPanorama };
};

const emitted = (onChange: { mock: { calls: unknown[][] } }, index = 0): DirectorProject => {
	const call = onChange.mock.calls[index];
	if (!call) throw new Error(`onChange 第 ${index + 1} 次没有调用`);
	return call[0] as DirectorProject;
};

describe("全景图面板", () => {
	it("没有来源也没有当前图时提示未连接", () => {
		mount();
		expect(screen.getByText("未连接全景图")).toBeTruthy();
		expect(screen.getByText("未选择全景图")).toBeTruthy();
	});

	it("有连线但没选时提示去来源里挑一张", () => {
		mount(createDefaultProject(), [pano()]);
		expect(screen.getByText("未选择全景图，可从下方来源里选一张")).toBeTruthy();
	});

	it("点「使用」把连线来源写成当前全景图", () => {
		const { onChange } = mount(createDefaultProject(), [pano()]);
		fireEvent.click(screen.getByRole("button", { name: "使用全景图 全景参考.png" }));
		expect(emitted(onChange).panorama).toEqual({
			kind: "workflow",
			url: "/pano.png",
			fileName: "全景参考.png",
			projection: "equirectangular",
			edgeId: "e1",
			sourceNodeId: "img",
		});
	});

	it("正在使用的来源按钮显示使用中", () => {
		const project = {
			...createDefaultProject(),
			panorama: {
				kind: "workflow" as const,
				url: "/pano.png",
				fileName: "全景参考.png",
				projection: "equirectangular" as const,
				edgeId: "e1",
				sourceNodeId: "img",
			},
		};
		mount(project, [pano()]);
		const button = screen.getByRole("button", { name: "使用全景图 全景参考.png" });
		expect(button.getAttribute("aria-pressed")).toBe("true");
		expect(button.textContent).toBe("使用中");
	});

	it("删除全景图只清当前图", () => {
		const project = {
			...createDefaultProject(),
			panorama: {
				kind: "local" as const,
				url: "/local.png",
				fileName: "本机.png",
				projection: "equirectangular" as const,
			},
		};
		const { onChange } = mount(project);
		fireEvent.click(screen.getByRole("button", { name: "删除全景图" }));
		expect(emitted(onChange).panorama).toBeNull();
		expect(emitted(onChange).objects).toHaveLength(project.objects.length);
	});

	it("断开连线交给画布删边，并顺手清掉当前图", () => {
		const project = {
			...createDefaultProject(),
			panorama: {
				kind: "workflow" as const,
				url: "/pano.png",
				fileName: "全景参考.png",
				projection: "equirectangular" as const,
				edgeId: "e1",
				sourceNodeId: "img",
			},
		};
		const { onChange, onRemoveWorkflowPanorama } = mount(project, [pano()]);
		fireEvent.click(screen.getByRole("button", { name: "断开连线 全景参考.png" }));
		expect(onRemoveWorkflowPanorama).toHaveBeenCalledWith("e1", "img");
		expect(emitted(onChange).panorama).toBeNull();
	});

	it("不支持的格式直接报错，不写进项目", () => {
		const { onChange } = mount();
		const input = screen.getByLabelText("导入全景图") as HTMLInputElement;
		const file = new File(["x"], "a.gif", { type: "image/gif" });
		fireEvent.change(input, { target: { files: [file] } });
		expect(screen.getByRole("alert").textContent).toBe("当前全景图仅支持 JPG / PNG / WEBP");
		expect(onChange).not.toHaveBeenCalled();
	});
});
