import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDefaultProject, type DirectorProject } from "../model/document";
import { characterOf } from "../state/project-operations";
import { bodyTypes } from "../spec/body-types";
import { poseControlGroups, posePresets } from "../spec/poses";
import { DirectorCharacterPanel } from "./DirectorCharacterPanel";

afterEach(() => {
	cleanup();
});

/** 默认项目里的第一个角色 id。 */
const defaultCharacterId = (project: DirectorProject): string => {
	const character = project.objects.find((object) => object.kind === "character");
	if (!character) throw new Error("默认项目缺少角色");
	return character.id;
};

const mount = () => {
	const project = createDefaultProject();
	const onChange = vi.fn();
	render(
		<DirectorCharacterPanel
			project={project}
			objectId={defaultCharacterId(project)}
			onChange={onChange}
		/>,
	);
	return { project, onChange, id: defaultCharacterId(project) };
};

/** 上游角色面板的姿势内容在「姿势」页里，测试要先切页。 */
const openPoseTab = () => {
	fireEvent.click(screen.getByRole("tab", { name: "姿势" }));
};

const channelCount = poseControlGroups.reduce((sum, group) => sum + group.controls.length, 0);

describe("角色面板", () => {
	it("有「属性 / 姿势」两个页签，默认在属性页", () => {
		mount();
		const tabs = screen.getAllByRole("tab");
		expect(tabs.map((tab) => tab.textContent)).toEqual(["属性", "姿势"]);
		expect(screen.getByRole("tab", { name: "属性" }).getAttribute("aria-selected")).toBe("true");
		// 属性页里是变换 + 素体 + 配色，没有姿势滑杆。
		expect(document.querySelectorAll('input[type="range"]').length).toBeLessThan(channelCount);
		expect(screen.queryByRole("button", { name: "T型" })).toBeNull();
	});

	it("属性页给出全部 8 种素体", () => {
		mount();
		expect(bodyTypes).toHaveLength(8);
		for (const bodyType of bodyTypes) {
			expect(screen.getByRole("button", { name: bodyType.label })).toBeTruthy();
		}
	});

	it("姿势页给出 25 条关节滑杆与全部预设", () => {
		mount();
		openPoseTab();
		expect(document.querySelectorAll('input[type="range"]')).toHaveLength(channelCount);
		expect(channelCount).toBe(25);
		for (const preset of posePresets) {
			expect(screen.getByRole("button", { name: preset.label })).toBeTruthy();
		}
	});

	it("选中姿势预设后回传的项目里关节值就是预设值", () => {
		const { onChange, project, id } = mount();
		openPoseTab();
		const preset = posePresets.find((item) => item.id === "sit");
		if (!preset) throw new Error("缺少 sit 预设");
		fireEvent.click(screen.getByRole("button", { name: preset.label }));
		expect(onChange).toHaveBeenCalledTimes(1);
		const next = onChange.mock.calls[0]?.[0] as DirectorProject;
		expect(characterOf(next, id)?.characterRig.posePresetId).toBe("sit");
		expect(characterOf(next, id)?.characterRig.controls).toEqual(preset.controls);
		expect(project).not.toBe(next);
	});

	it("换素体只改素体，关节值保留", () => {
		const { onChange } = mount();
		fireEvent.click(screen.getByRole("button", { name: "儿童素体" }));
		const next = onChange.mock.calls[0]?.[0] as DirectorProject;
		const character = next.objects.find((object) => object.kind === "character");
		expect(character?.bodyType).toBe("child");
		expect(character?.characterRig.controls).toEqual(
			createDefaultProject().objects.find((object) => object.kind === "character")?.characterRig
				.controls,
		);
	});

	it("拖动通道滑杆只写这一个通道，并清掉预设标记", () => {
		const { onChange, id } = mount();
		openPoseTab();
		const slider = screen.getByLabelText("头部点头");
		fireEvent.change(slider, { target: { value: "12" } });
		const next = onChange.mock.calls[0]?.[0] as DirectorProject;
		const rig = characterOf(next, id)?.characterRig;
		expect(rig?.posePresetId).toBe("");
		expect(rig?.controls["head.pitch"]).toBe(12);
	});

	it("配色按钮回传十六进制颜色", () => {
		const { onChange, id } = mount();
		fireEvent.click(screen.getByRole("button", { name: "配色 #E0524D" }));
		const next = onChange.mock.calls[0]?.[0] as DirectorProject;
		expect(characterOf(next, id)?.color).toBe("#E0524D");
	});

	it("角色颜色取色器与 HEX 两个入口都写同一个值", () => {
		const { onChange, id } = mount();
		fireEvent.change(screen.getByLabelText("角色颜色"), { target: { value: "#123456" } });
		const first = onChange.mock.calls[0]?.[0] as DirectorProject;
		expect(characterOf(first, id)?.color).toBe("#123456");

		fireEvent.change(screen.getByLabelText("角色颜色 HEX"), { target: { value: "#654321" } });
		const second = onChange.mock.calls[1]?.[0] as DirectorProject;
		expect(characterOf(second, id)?.color).toBe("#654321");
	});

	it("统一缩放一次写三个轴", () => {
		const { onChange, id } = mount();
		fireEvent.change(screen.getByLabelText("角色统一缩放滑杆"), { target: { value: "1.5" } });
		const next = onChange.mock.calls[0]?.[0] as DirectorProject;
		expect(next.objects.find((object) => object.id === id)?.transform.scale).toEqual([
			1.5, 1.5, 1.5,
		]);
	});

	it("选中的不是角色时显示提示而不是空面板", () => {
		const project = createDefaultProject();
		render(<DirectorCharacterPanel project={project} objectId="cam_object_1" onChange={vi.fn()} />);
		expect(screen.getByText("当前选中的对象不是角色，角色面板不适用。")).toBeTruthy();
	});
});
