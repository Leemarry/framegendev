import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDefaultProject, type DirectorProject } from "../model/document";
import { addCrowd, addGeometry } from "../state/project-operations";
import { DirectorObjectTree } from "./DirectorObjectTree";

afterEach(() => {
	cleanup();
});

const mount = (
	project: DirectorProject = createDefaultProject(),
	selectedId: string | null = null,
) => {
	const onChange = vi.fn();
	const onSelect = vi.fn();
	render(
		<DirectorObjectTree
			project={project}
			selectedId={selectedId}
			onSelect={onSelect}
			onChange={onChange}
		/>,
	);
	return { project, onChange, onSelect };
};

describe("场景对象树", () => {
	it("按角色/道具/机位分组列出全部对象", () => {
		const project = addGeometry(createDefaultProject(), "sphere");
		mount(project);
		for (const object of project.objects) {
			expect(screen.getByRole("button", { name: new RegExp(`^${object.name}`) })).toBeTruthy();
		}
		expect(screen.getByRole("group", { name: "角色分组" })).toBeTruthy();
		expect(screen.getByRole("group", { name: "道具分组" })).toBeTruthy();
	});

	it("空场景给出提示而不是空白列表", () => {
		mount({ ...createDefaultProject(), objects: [] });
		expect(screen.getByText("场景还是空的，用下方工具条添加角色或道具。")).toBeTruthy();
	});

	it("搜索按名字过滤，没命中显示未搜索到内容", () => {
		const project = addGeometry(createDefaultProject(), "sphere");
		mount(project);
		const input = screen.getByLabelText("搜索场景内容");
		fireEvent.change(input, { target: { value: "球" } });
		expect(screen.queryByRole("group", { name: "角色分组" })).toBeNull();

		fireEvent.change(input, { target: { value: "不存在的名字" } });
		expect(screen.getByText("未搜索到内容")).toBeTruthy();
	});

	it("点对象名回传对象 id", () => {
		const { project, onSelect } = mount();
		const character = project.objects.find((object) => object.kind === "character");
		fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${character?.name}`) }));
		expect(onSelect).toHaveBeenCalledWith(character?.id);
	});

	it("可见与锁定互不影响", () => {
		const { project, onChange } = mount();
		const character = project.objects.find((object) => object.kind === "character");
		const name = character?.name ?? "";

		fireEvent.click(screen.getByRole("switch", { name: `${name} 可见` }));
		const hidden = onChange.mock.calls[0]?.[0] as DirectorProject;
		expect(hidden.objects[0]?.visible).toBe(false);
		expect(hidden.objects[0]?.locked).toBe(false);

		fireEvent.click(screen.getByRole("switch", { name: `${name} 锁定` }));
		const locked = onChange.mock.calls[1]?.[0] as DirectorProject;
		expect(locked.objects[0]?.locked).toBe(true);
	});

	it("删除对象后清空选中", () => {
		const project = createDefaultProject();
		const character = project.objects.find((object) => object.kind === "character");
		const { onChange, onSelect } = mount(project, character?.id ?? null);
		const name = character?.name ?? "";
		fireEvent.click(screen.getByRole("button", { name: `删除 ${name}` }));
		const next = onChange.mock.calls[0]?.[0] as DirectorProject;
		expect(next.objects.some((object) => object.kind === "character")).toBe(false);
		expect(onSelect).toHaveBeenCalledWith(null);
	});

	it("群众成员收进成员预览，点成员可以选中", () => {
		const project = addCrowd(createDefaultProject(), { rows: 2, columns: 2 });
		const { onSelect } = mount(project);
		const members = project.objects.filter(
			(object) => object.kind === "character" && object.crowdId,
		);
		const leader = members[0];
		if (!leader) throw new Error("群众没有成员");

		// 队首那行给出成员预览列表，其余成员不再平铺成独立行。
		const preview = screen.getByRole("list", { name: `${leader.name} 成员预览` });
		expect(preview.querySelectorAll("li")).toHaveLength(members.length - 1);
		expect(screen.queryByRole("button", { name: members[1]?.name ?? "" })).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: members[1]?.name ?? "" }));
		expect(onSelect).toHaveBeenCalledWith(members[1]?.id);
	});
});
