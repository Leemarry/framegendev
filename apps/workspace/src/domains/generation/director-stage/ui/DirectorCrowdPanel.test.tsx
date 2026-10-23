import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDefaultProject, type DirectorProject } from "../model/document";
import { addCrowd } from "../state/project-operations";
import { DirectorCrowdPanel } from "./DirectorCrowdPanel";

afterEach(() => {
	cleanup();
});

const emptyProject = (): DirectorProject => {
	const base = createDefaultProject();
	return { ...base, objects: [], crowds: [] };
};

/** 取第 n 次 onChange 回传的项目；缺失就让测试直接失败。 */
const emitted = (onChange: { mock: { calls: unknown[][] } }, index = 0): DirectorProject => {
	const call = onChange.mock.calls[index];
	if (!call) throw new Error(`onChange 第 ${index + 1} 次没有调用`);
	return call[0] as DirectorProject;
};

const crowdMembers = (project: DirectorProject) =>
	project.objects.filter((object) => object.kind === "character");

describe("群众面板", () => {
	it("没有阵列时给出提示", () => {
		render(<DirectorCrowdPanel project={emptyProject()} onChange={vi.fn()} />);
		expect(screen.getByText("还没有群众阵列。")).toBeTruthy();
	});

	it("点添加阵列生成 3x3 共 9 个成员", () => {
		const onChange = vi.fn();
		render(<DirectorCrowdPanel project={emptyProject()} onChange={onChange} />);
		fireEvent.click(screen.getByRole("button", { name: "添加阵列" }));
		const next = emitted(onChange);
		expect(next.crowds).toHaveLength(1);
		expect(crowdMembers(next)).toHaveLength(9);
	});

	it("显示阵列标签与成员按钮", () => {
		const project = addCrowd(emptyProject(), { rows: 2, columns: 2 });
		render(<DirectorCrowdPanel project={project} onChange={vi.fn()} />);
		expect(screen.getByText("群众（2x2）")).toBeTruthy();
		// 4 个成员各一个按钮
		expect(screen.getAllByRole("button", { name: /角色/ })).toHaveLength(4);
	});

	it("拖行数滑杆按新规模重排出成员", () => {
		const project = addCrowd(emptyProject(), { rows: 2, columns: 2 });
		const crowdId = project.crowds[0]?.id ?? "";
		const onChange = vi.fn();
		render(<DirectorCrowdPanel project={project} onChange={onChange} />);
		fireEvent.change(screen.getByLabelText(`${crowdId} 群众行数`), { target: { value: "3" } });
		const next = emitted(onChange);
		expect(next.crowds[0]?.rows).toBe(3);
		expect(crowdMembers(next)).toHaveLength(6);
	});

	it("换素体同步到全组成员", () => {
		const project = addCrowd(emptyProject(), { rows: 2, columns: 2 });
		const crowdId = project.crowds[0]?.id ?? "";
		const onChange = vi.fn();
		render(<DirectorCrowdPanel project={project} onChange={onChange} />);
		fireEvent.change(screen.getByLabelText(`${crowdId} 素体`), { target: { value: "chibi" } });
		const next = emitted(onChange);
		expect(crowdMembers(next).every((member) => member.bodyType === "chibi")).toBe(true);
	});

	it("删除阵列把成员与记录一起清掉", () => {
		const project = addCrowd(emptyProject(), { rows: 2, columns: 2 });
		const onChange = vi.fn();
		render(<DirectorCrowdPanel project={project} onChange={onChange} />);
		fireEvent.click(screen.getByRole("button", { name: "删除阵列" }));
		const next = emitted(onChange);
		expect(next.crowds).toHaveLength(0);
		expect(crowdMembers(next)).toHaveLength(0);
	});

	it("点成员按钮回传成员 id", () => {
		const project = addCrowd(emptyProject(), { rows: 1, columns: 2 });
		const memberId = crowdMembers(project)[0]?.id ?? "";
		const onSelect = vi.fn();
		render(<DirectorCrowdPanel project={project} onChange={vi.fn()} onSelect={onSelect} />);
		fireEvent.click(screen.getAllByRole("button", { name: /角色/ })[0]);
		expect(onSelect).toHaveBeenCalledWith(memberId);
	});

	// 上游群众是一个「组」：改整组位置时成员整体跟着走，不是逐个挪。
	it("整组位置把整个阵列一起平移", () => {
		const project = addCrowd(emptyProject(), { rows: 2, columns: 2 });
		const crowdId = project.crowds[0]?.id ?? "";
		const before = crowdMembers(project).map((member) => member.transform.position[0]);
		const onChange = vi.fn();
		render(<DirectorCrowdPanel project={project} onChange={onChange} />);
		fireEvent.change(screen.getByLabelText(`${crowdId} 整组位置 X`), {
			target: { value: "4" },
		});
		const next = emitted(onChange);
		expect(next.crowds[0]?.position[0]).toBe(4);
		const after = crowdMembers(next).map((member) => member.transform.position[0]);
		// 每个成员都按同样增量（4 - 原锚点）移动，成员之间的相对关系不变。
		const offset = 4 - (project.crowds[0]?.position[0] ?? 0);
		expect(after.map((x, index) => Number((x - (before[index] ?? 0)).toFixed(4)))).toEqual(
			after.map(() => Number(offset.toFixed(4))),
		);
	});
});
