import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDefaultProject, type DirectorProject } from "../model/document";
import { addGeometry } from "../state/project-operations";
import { DirectorPropHuePanel } from "./DirectorPropHuePanel";

afterEach(() => {
	cleanup();
});

/** 默认项目 + 一个球体道具。 */
const withSphere = () => {
	const project = addGeometry(createDefaultProject(), "sphere");
	const prop = project.objects.find(
		(object) => object.kind === "prop" && Boolean(object.geometryType),
	);
	if (!prop) throw new Error("没有创建出几何体道具");
	return { project, id: prop.id };
};

const mount = (project: DirectorProject, objectId: string) => {
	const onChange = vi.fn();
	render(<DirectorPropHuePanel project={project} objectId={objectId} onChange={onChange} />);
	return { onChange };
};

describe("模型颜色", () => {
	it("取色器和 HEX 输入写同一个颜色", () => {
		const { project, id } = withSphere();
		const { onChange } = mount(project, id);

		fireEvent.change(screen.getByLabelText("模型颜色"), { target: { value: "#123456" } });
		expect(
			onChange.mock.calls[0]?.[0].objects.find((o: { id: string }) => o.id === id)?.color,
		).toBe("#123456");

		fireEvent.change(screen.getByLabelText("模型颜色 HEX"), { target: { value: "#654321" } });
		expect(
			onChange.mock.calls[1]?.[0].objects.find((o: { id: string }) => o.id === id)?.color,
		).toBe("#654321");
	});

	it("导入的模型不改颜色，这一段不出现", () => {
		const project = createDefaultProject();
		const imported = {
			...project,
			objects: [
				...project.objects,
				{
					id: "prop_imported",
					name: "机器人",
					kind: "prop" as const,
					visible: true,
					locked: false,
					transform: {
						position: [0, 0, 0] as [number, number, number],
						rotation: [0, 0, 0] as [number, number, number],
						scale: [1, 1, 1] as [number, number, number],
					},
					assetRefId: "asset_1",
				},
			],
		};
		const { container } = render(
			<DirectorPropHuePanel project={imported} objectId="prop_imported" onChange={vi.fn()} />,
		);
		expect(container.firstElementChild).toBeNull();
	});
});
