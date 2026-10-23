import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDefaultProject, type DirectorProject } from "../model/document";
import { addModelAsset, addModelProp } from "../state/project-operations";
import { DirectorModelPanel } from "./DirectorModelPanel";

afterEach(() => {
	cleanup();
});

const emitted = (onChange: { mock: { calls: unknown[][] } }, index = 0): DirectorProject => {
	const call = onChange.mock.calls[index];
	if (!call) throw new Error(`onChange 第 ${index + 1} 次没有调用`);
	return call[0] as DirectorProject;
};

const withAsset = (): DirectorProject =>
	addModelAsset(createDefaultProject(), { fileName: "chair.obj" });

describe("模型面板", () => {
	it("没有素材时给出提示", () => {
		render(
			<DirectorModelPanel project={createDefaultProject()} onChange={vi.fn()} onImport={vi.fn()} />,
		);
		expect(screen.getByText("暂无任何模型")).toBeTruthy();
	});

	it("选择文件后把 File 交给调用方", () => {
		const onImport = vi.fn();
		render(
			<DirectorModelPanel
				project={createDefaultProject()}
				onChange={vi.fn()}
				onImport={onImport}
			/>,
		);
		const file = new File(["v 0 0 0"], "chair.obj", { type: "text/plain" });
		const input = screen.getByLabelText("导入模型") as HTMLInputElement;
		fireEvent.change(input, { target: { files: [file] } });
		expect(onImport).toHaveBeenCalledWith(file);
	});

	it("列出已登记素材与已摆放数量", () => {
		const once = withAsset();
		const assetId = once.assets[0]?.id ?? "";
		const project = addModelProp(once, assetId);
		render(<DirectorModelPanel project={project} onChange={vi.fn()} onImport={vi.fn()} />);
		expect(screen.getByText("chair")).toBeTruthy();
		expect(screen.getByText("×1")).toBeTruthy();
	});

	it("摆放按钮往场景里加一个道具", () => {
		const project = withAsset();
		const onChange = vi.fn();
		render(<DirectorModelPanel project={project} onChange={onChange} onImport={vi.fn()} />);
		fireEvent.click(screen.getByRole("button", { name: "摆放" }));
		const next = emitted(onChange);
		expect(next.objects.filter((object) => object.kind === "prop")).toHaveLength(1);
	});

	it("删除按钮移除素材与它的道具", () => {
		const withOne = withAsset();
		const assetId = withOne.assets[0]?.id ?? "";
		const project = addModelProp(withOne, assetId);
		const onChange = vi.fn();
		render(<DirectorModelPanel project={project} onChange={onChange} onImport={vi.fn()} />);
		fireEvent.click(screen.getByRole("button", { name: "删除模型 chair" }));
		const next = emitted(onChange);
		expect(next.assets).toHaveLength(0);
		expect(next.objects.filter((object) => object.kind === "prop")).toHaveLength(0);
	});

	it("二进制缺失时显式提示", () => {
		const project = withAsset();
		const assetId = project.assets[0]?.id ?? "";
		render(
			<DirectorModelPanel
				project={project}
				onChange={vi.fn()}
				onImport={vi.fn()}
				missingAssetIds={[assetId]}
			/>,
		);
		expect(screen.getByText("模型文件缺失")).toBeTruthy();
	});
});

describe("素材库模型", () => {
	const libraryModels = [
		{ id: "asset_1", name: "机器人.glb", fileName: "机器人.glb", url: "/media/asset_1.glb" },
	];

	it("列出素材库模型并可放进场景", () => {
		const onUseLibraryModel = vi.fn();
		render(
			<DirectorModelPanel
				project={createDefaultProject()}
				onChange={vi.fn()}
				onImport={vi.fn()}
				libraryModels={libraryModels}
				onUseLibraryModel={onUseLibraryModel}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "放入场景 机器人.glb" }));
		expect(onUseLibraryModel).toHaveBeenCalledWith(libraryModels[0]);
	});

	it("没有素材库模型时不显示这一段", () => {
		render(
			<DirectorModelPanel project={createDefaultProject()} onChange={vi.fn()} onImport={vi.fn()} />,
		);
		expect(screen.queryByText("素材库模型")).toBeNull();
	});
});
