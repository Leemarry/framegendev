import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDefaultProject, type DirectorProject } from "../model/document";
import { addModelAsset } from "../state/project-operations";
import { DirectorModelLibraryDialog } from "./DirectorModelLibraryDialog";

afterEach(() => {
	cleanup();
});

const mount = (
	project: DirectorProject = createDefaultProject(),
	extra: {
		libraryModels?: { id: string; name: string; fileName: string; url: string }[];
		missingAssetIds?: string[];
	} = {},
) => {
	const onClose = vi.fn();
	const onImport = vi.fn();
	const onChange = vi.fn();
	const onUseLibraryModel = vi.fn();
	const onReimport = vi.fn();
	render(
		<DirectorModelLibraryDialog
			project={project}
			onChange={onChange}
			onImport={onImport}
			onReimport={onReimport}
			onClose={onClose}
			libraryModels={extra.libraryModels}
			onUseLibraryModel={onUseLibraryModel}
			missingAssetIds={extra.missingAssetIds}
		/>,
	);
	return { onClose, onImport, onChange, onUseLibraryModel, onReimport };
};

/** 造一个「我的模型」素材，卡片网格才有东西可列。 */
const projectWithModel = () =>
	addModelAsset(createDefaultProject(), { fileName: "chair.fbx", name: "椅子" });

describe("模型库弹层", () => {
	it("是带名字的对话框，标题栏有关闭按钮", () => {
		const { onClose } = mount();
		expect(screen.getByRole("dialog", { name: "模型库" })).toBeTruthy();
		expect(screen.getByText("模型库")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "关闭模型库" }));
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it("空库时给出「暂无任何模型」和「本地导入」，并且不渲染网格", () => {
		mount();
		expect(screen.getByRole("status", { name: "暂无任何模型" })).toBeTruthy();
		expect(screen.getByText("暂无任何模型")).toBeTruthy();
		expect(screen.queryByRole("list", { name: "模型列表" })).toBeNull();
	});

	it("没有模型时只有「我的模型」一个页签", () => {
		mount();
		expect(screen.getAllByRole("tab")).toHaveLength(1);
	});

	it("导入文件交给调用方", () => {
		const { onImport } = mount();
		const file = new File(["x"], "chair.fbx", { type: "application/octet-stream" });
		fireEvent.change(screen.getByLabelText("导入模型"), { target: { files: [file] } });
		expect(onImport).toHaveBeenCalledWith(file);
	});

	it("有模型时列成卡片网格，点卡片添加进场景并关掉浮层", () => {
		const project = projectWithModel();
		const { onChange, onClose } = mount(project);
		expect(screen.getByRole("list", { name: "模型列表" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "添加模型 椅子" }));
		const next = onChange.mock.calls[0]?.[0] as DirectorProject;
		expect(next.objects.some((object) => object.kind === "prop")).toBe(true);
		expect(onClose).toHaveBeenCalled();
	});

	it("卡片上的删除按钮移除素材", () => {
		const project = projectWithModel();
		const assetId = project.assets.find((asset) => asset.kind === "prop")?.id ?? "";
		const { onChange } = mount(project);
		fireEvent.click(screen.getByRole("button", { name: "删除模型 椅子" }));
		const next = onChange.mock.calls[0]?.[0] as DirectorProject;
		expect(next.assets.some((asset) => asset.id === assetId)).toBe(false);
	});

	it("有素材库模型时多一个页签，点卡片放入场景", () => {
		const { onUseLibraryModel } = mount(createDefaultProject(), {
			libraryModels: [{ id: "lib_1", name: "树", fileName: "tree.glb", url: "/tree.glb" }],
		});
		expect(screen.getAllByRole("tab")).toHaveLength(2);
		fireEvent.click(screen.getByRole("tab", { name: "素材库模型" }));
		fireEvent.click(screen.getByRole("button", { name: "放入场景 树" }));
		expect(onUseLibraryModel).toHaveBeenCalledWith(expect.objectContaining({ id: "lib_1" }));
	});

	it("网格里始终留一张「本地导入」卡", () => {
		mount(projectWithModel());
		expect(screen.getByRole("button", { name: "本地导入" })).toBeTruthy();
	});

	// 上游：模型文件只保存在原导入设备，换设备后要能就地把文件补回去。
	it("模型文件缺失时给出说明和重新导入入口", () => {
		const project = projectWithModel();
		const assetId = project.assets.find((asset) => asset.kind === "prop")?.id ?? "";
		mount(project, { missingAssetIds: [assetId] });
		expect(screen.getByRole("region", { name: "重新导入模型文件" })).toBeTruthy();
		expect(screen.getByText("模型文件只保存在原导入设备，重新导入后继承之前模型数据")).toBeTruthy();
		expect(screen.getByRole("button", { name: "重新导入模型 椅子" })).toBeTruthy();
	});

	it("重新导入交回原素材 id 和选中的文件", () => {
		const project = projectWithModel();
		const assetId = project.assets.find((asset) => asset.kind === "prop")?.id ?? "";
		const { onReimport } = mount(project, { missingAssetIds: [assetId] });
		fireEvent.click(screen.getByRole("button", { name: "重新导入模型 椅子" }));
		const file = new File(["x"], "CHAIR.fbx", { type: "application/octet-stream" });
		fireEvent.change(screen.getByLabelText("选择要重新导入的模型文件"), {
			target: { files: [file] },
		});
		expect(onReimport).toHaveBeenCalledWith(assetId, file);
	});

	it("没有缺失时不显示重新导入区", () => {
		mount(projectWithModel());
		expect(screen.queryByRole("region", { name: "重新导入模型文件" })).toBeNull();
	});

	// 上游有 asset-import-item / asset-import-status：大文件解析要几秒，必须给状态。
	it("导入记录按状态显示导入中、已完成与失败原因", () => {
		const { onClose } = mount();
		cleanup();
		render(
			<DirectorModelLibraryDialog
				project={projectWithModel()}
				onChange={vi.fn()}
				onImport={vi.fn()}
				onReimport={vi.fn()}
				onClose={onClose}
				imports={[
					{ key: "a", fileName: "robot.obj", status: "importing" },
					{ key: "b", fileName: "table.obj", status: "done" },
					{ key: "c", fileName: "broken.fbx", status: "error", message: "模型保存失败" },
				]}
			/>,
		);
		expect(screen.getByRole("list", { name: "模型导入状态" }).textContent).toContain("robot.obj");
		expect(screen.getByText("导入中…")).toBeTruthy();
		expect(screen.getByText("已完成")).toBeTruthy();
		expect(screen.getByText("模型保存失败")).toBeTruthy();
	});

	it("一次选多个文件时逐个交给调用方", () => {
		const { onImport } = mount();
		const files = [
			new File(["a"], "robot.obj", { type: "application/octet-stream" }),
			new File(["b"], "table.obj", { type: "application/octet-stream" }),
		];
		fireEvent.change(screen.getByLabelText("导入模型"), { target: { files } });
		expect(onImport).toHaveBeenCalledTimes(2);
		expect(onImport).toHaveBeenNthCalledWith(1, files[0]);
		expect(onImport).toHaveBeenNthCalledWith(2, files[1]);
	});
});
