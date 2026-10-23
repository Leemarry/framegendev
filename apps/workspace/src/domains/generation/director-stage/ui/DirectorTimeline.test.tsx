import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDefaultProject, type DirectorProject } from "../model/document";
import { upsertKeyframe } from "../state/timeline-operations";
import { DirectorTimeline } from "./DirectorTimeline";

afterEach(() => {
	cleanup();
});

const emitted = (onChange: unknown, index = 0): DirectorProject => {
	const call = (onChange as { mock: { calls: unknown[][] } }).mock.calls[index];
	if (!call) throw new Error(`onChange 第 ${index + 1} 次没有调用`);
	return call[0] as DirectorProject;
};

const characterId = (project: DirectorProject) => {
	const character = project.objects.find((object) => object.kind === "character");
	if (!character) throw new Error("默认项目缺少角色");
	return character.id;
};

const mount = (overrides: Partial<Parameters<typeof DirectorTimeline>[0]> = {}) => {
	const project = createDefaultProject();
	const props = {
		project,
		onChange: vi.fn(),
		selectedId: characterId(project),
		time: 0,
		onTimeChange: vi.fn(),
		playing: false,
		onPlayingChange: vi.fn(),
		loop: false,
		onLoopChange: vi.fn(),
		...overrides,
	};
	render(<DirectorTimeline {...props} />);
	return props;
};

describe("时间轴面板", () => {
	it("场景对象行可选择和展开其它对象，不丢当前轨道", () => {
		const onSelect = vi.fn();
		const props = mount({ onSelect });
		const camera = props.project.objects.find((object) => object.kind === "camera")!;
		fireEvent.click(screen.getByRole("button", { name: camera.name }));
		expect(onSelect).toHaveBeenCalledWith(camera.id);
		fireEvent.click(screen.getByRole("button", { name: "展开 " + camera.name + " 轨道" }));
		expect(screen.getAllByText("位置")).toHaveLength(2);
		expect(screen.getByText("视野")).toBeTruthy();
	});
	it("没有选中对象时提示先选对象", () => {
		mount({ selectedId: null });
		expect(screen.getByText("先在场景里选中对象，再记录关键帧。")).toBeTruthy();
	});

	it("角色有位置/旋转/缩放/姿势四条轨道", () => {
		mount();
		for (const label of ["位置", "旋转", "缩放", "姿势"]) {
			expect(screen.getByText(label)).toBeTruthy();
		}
		expect(screen.queryByText("视野")).toBeNull();
	});

	it("播放按钮切换播放状态", () => {
		const props = mount();
		fireEvent.click(screen.getByRole("button", { name: "播放" }));
		expect(props.onPlayingChange).toHaveBeenCalledWith(true);
	});

	it("播放中显示暂停", () => {
		mount({ playing: true });
		expect(screen.getByRole("button", { name: "暂停" })).toBeTruthy();
	});

	it("循环开关回传取反值", () => {
		const props = mount();
		fireEvent.click(screen.getByRole("switch", { name: "循环播放" }));
		expect(props.onLoopChange).toHaveBeenCalledWith(true);
	});

	it("拖播放头回传时间", () => {
		const props = mount();
		fireEvent.change(screen.getByLabelText("时间轴播放头"), { target: { value: "1.5" } });
		expect(props.onTimeChange).toHaveBeenCalledWith(1.5);
	});

	it("记录按钮在当前时间写入关键帧", () => {
		const props = mount({ time: 1 });
		const records = screen.getAllByRole("button", { name: "记录" });
		fireEvent.click(records[0]!);
		const next = emitted(props.onChange);
		expect(next.timeline.tracks).toHaveLength(1);
		expect(next.timeline.tracks[0]?.property).toBe("position");
		expect(next.timeline.tracks[0]?.keyframes[0]?.time).toBe(1);
	});

	it("当前帧没有关键帧时删帧按钮禁用", () => {
		mount({ time: 1 });
		expect(screen.getAllByRole("button", { name: /删除 位置 当前帧/ })[0]).toHaveProperty(
			"disabled",
			true,
		);
	});

	it("有当前帧时可以删掉它", () => {
		const project = createDefaultProject();
		const id = characterId(project);
		const withKey = upsertKeyframe(
			project,
			{ targetType: "object", targetId: id, property: "position" },
			1,
			[1, 0, 0],
		);
		const onChange = vi.fn();
		render(
			<DirectorTimeline
				project={withKey}
				onChange={onChange}
				selectedId={id}
				time={1}
				onTimeChange={vi.fn()}
				playing={false}
				onPlayingChange={vi.fn()}
				loop={false}
				onLoopChange={vi.fn()}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "删除 位置 当前帧" }));
		expect(emitted(onChange).timeline.tracks).toHaveLength(0);
	});

	it("点关键帧标记把播放头移到该帧", () => {
		const project = createDefaultProject();
		const id = characterId(project);
		const withKey = upsertKeyframe(
			project,
			{ targetType: "object", targetId: id, property: "position" },
			2,
			[1, 0, 0],
		);
		const onTimeChange = vi.fn();
		render(
			<DirectorTimeline
				project={withKey}
				onChange={vi.fn()}
				selectedId={id}
				time={0}
				onTimeChange={onTimeChange}
				playing={false}
				onPlayingChange={vi.fn()}
				loop={false}
				onLoopChange={vi.fn()}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: /2.00 秒关键帧/ }));
		expect(onTimeChange).toHaveBeenCalledWith(2);
	});

	it("改时间轴时长写回项目", () => {
		const props = mount();
		fireEvent.change(screen.getByLabelText("时间轴时长"), { target: { value: "5" } });
		expect(emitted(props.onChange).timeline.durationSeconds).toBe(5);
	});
});

describe("撤销与重做", () => {
	const mountWithHistory = (canUndo: boolean, canRedo: boolean) => {
		const project = createDefaultProject();
		const props = {
			project,
			onChange: vi.fn(),
			selectedId: characterId(project),
			time: 0,
			onTimeChange: vi.fn(),
			playing: false,
			onPlayingChange: vi.fn(),
			loop: false,
			onLoopChange: vi.fn(),
			onUndo: vi.fn(),
			onRedo: vi.fn(),
			canUndo,
			canRedo,
		};
		render(<DirectorTimeline {...props} />);
		return props;
	};

	it("可撤销时点撤销回传", () => {
		const props = mountWithHistory(true, false);
		fireEvent.click(screen.getByRole("button", { name: "撤销" }));
		expect(props.onUndo).toHaveBeenCalledTimes(1);
	});

	it("无可撤销/可重做时按钮禁用", () => {
		mountWithHistory(false, false);
		expect(screen.getByRole("button", { name: "撤销" })).toHaveProperty("disabled", true);
		expect(screen.getByRole("button", { name: "重做" })).toHaveProperty("disabled", true);
	});

	it("可重做时点重做回传", () => {
		const props = mountWithHistory(true, true);
		fireEvent.click(screen.getByRole("button", { name: "重做" }));
		expect(props.onRedo).toHaveBeenCalledTimes(1);
	});
});
