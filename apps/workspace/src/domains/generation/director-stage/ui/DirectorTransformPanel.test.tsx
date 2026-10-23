import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDefaultProject, type DirectorProject } from "../model/document";
import { DirectorTransformPanel } from "./DirectorTransformPanel";

afterEach(() => {
	cleanup();
});

const characterId = (project: DirectorProject): string => {
	const character = project.objects.find((object) => object.kind === "character");
	if (!character) throw new Error("默认项目缺少角色");
	return character.id;
};

const mount = (objectId: string | null) => {
	const project = createDefaultProject();
	const onChange = vi.fn();
	render(
		<DirectorTransformPanel
			project={project}
			objectId={objectId ?? characterId(project)}
			onChange={onChange}
		/>,
	);
	return { project, onChange };
};

describe("变换面板", () => {
	it("名称确认时复用对象改名操作，空白不覆盖原名", () => {
		const { onChange, project } = mount(null);
		const input = screen.getByLabelText("角色名称");
		fireEvent.change(input, { target: { value: "  新主角  " } });
		fireEvent.blur(input);
		const next = onChange.mock.calls[0]?.[0] as DirectorProject;
		expect(next.objects.find((object) => object.id === characterId(project))?.name).toBe("新主角");
		expect(next.objects[0]?.transform).toEqual(project.objects[0]?.transform);
		onChange.mockClear();
		fireEvent.change(input, { target: { value: "  " } });
		fireEvent.blur(input);
		expect(onChange).not.toHaveBeenCalled();
		expect(input).toHaveProperty("value", project.objects[0]?.name);
	});
	it("没有选中对象时给提示", () => {
		const project = createDefaultProject();
		render(<DirectorTransformPanel project={project} objectId={null} onChange={vi.fn()} />);
		expect(screen.getByText("先在场景里选中一个对象。")).toBeTruthy();
	});

	it("位置滑杆只改对应轴", () => {
		const { onChange, project } = mount(null);
		fireEvent.change(screen.getByLabelText("角色位置 X"), { target: { value: "3.5" } });
		const next = onChange.mock.calls[0]?.[0] as DirectorProject;
		const transform = next.objects.find((object) => object.id === characterId(project))?.transform;
		expect(transform?.position[0]).toBe(3.5);
		expect(transform?.position[1]).toBe(0);
		expect(transform?.position[2]).toBe(0);
	});

	it("旋转滑杆写入角度", () => {
		const { onChange, project } = mount(null);
		fireEvent.change(screen.getByLabelText("角色旋转 Y"), { target: { value: "45" } });
		const next = onChange.mock.calls[0]?.[0] as DirectorProject;
		const transform = next.objects.find((object) => object.id === characterId(project))?.transform;
		expect(transform?.rotation[1]).toBe(45);
	});

	it("角色缩放按 0.2–3 夹紧", () => {
		const { onChange } = mount(null);
		fireEvent.change(screen.getByLabelText("角色缩放 X"), { target: { value: "9" } });
		const next = onChange.mock.calls[0]?.[0] as DirectorProject;
		expect(next.objects[0]?.transform.scale[0]).toBe(3);
	});

	it("重置变换把位置归零但保留名字", () => {
		const project = createDefaultProject();
		const id = characterId(project);
		const moved: DirectorProject = {
			...project,
			objects: project.objects.map((object) =>
				object.id === id
					? { ...object, transform: { ...object.transform, position: [4, 0, 2] } }
					: object,
			),
		};
		const onChange = vi.fn();
		render(<DirectorTransformPanel project={moved} objectId={id} onChange={onChange} />);
		fireEvent.click(screen.getByRole("button", { name: "重置变换" }));
		const next = onChange.mock.calls[0]?.[0] as DirectorProject;
		expect(next.objects.find((object) => object.id === id)?.transform.position).toEqual([0, 0, 0]);
		expect(next.objects.find((object) => object.id === id)?.name).toBe(
			project.objects.find((object) => object.id === id)?.name,
		);
	});
});
