/**
 * 宿主集成测试：验证"点开导演台"这条最短路径不会走错。
 *
 * 3D 那一层用 mock 顶掉（jsdom 没有 WebGL），这里只关心三件事：
 * 新节点不以错误页开场、开门即全屏、配置只增不改。
 */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WorkflowDirectorStage } from "./WorkflowDirectorStage";
import type { WorkflowNode } from "../../lib/workflow-schema-v4";
import { createDefaultProject, type DirectorProject } from "../../director-stage/model/document";

vi.mock("../../director-stage/ui/DirectorStageShell", () => ({
	// 退出入口在导演台自己的顶栏里，所以假外壳要把 onExit 接出来，才能验证接线。
	DirectorStageShell: ({
		onExit,
		onChange,
		project,
	}: {
		onExit?: () => void;
		onChange: (project: DirectorProject, immediate?: boolean) => void;
		project: DirectorProject;
	}) => (
		<div data-testid="director-stage-shell">
			导演台外壳
			<button type="button" onClick={() => onChange(project, true)}>
				保存计划
			</button>
			{onExit ? (
				<button type="button" onClick={onExit}>
					退出导演台
				</button>
			) : null}
		</div>
	),
}));

// 弹窗走 Portal，离开时要显式清掉，否则下一个用例会撞上上一个的 DOM。
afterEach(cleanup);

const createNode = (config: unknown): WorkflowNode =>
	({
		id: "node-director",
		type: "director3D",
		position: { x: 0, y: 0 },
		data: { config },
	}) as unknown as WorkflowNode;

const mount = (config: unknown, onConfigChange = vi.fn()) => {
	render(
		<WorkflowDirectorStage
			node={createNode(config)}
			projectId="p-1"
			onConfigChange={onConfigChange}
			onClose={vi.fn()}
			onAssets={vi.fn()}
		/>,
	);
	return { onConfigChange };
};

describe("导演台宿主", () => {
	it("新节点没有 directorStage 时直接进工作台，不显示错误页", () => {
		mount({ params: { prompt: "向前走" } });
		expect(screen.getByTestId("director-stage-shell")).toBeTruthy();
		expect(screen.queryByText(/导演台数据读取失败/)).toBeNull();
	});

	it("点开就是整屏工作台，不再套一层弹窗标题栏", () => {
		mount({ params: {} });
		expect(screen.getByTestId("director-stage-shell")).toBeTruthy();
		// 导演台自己的顶栏已经是标题栏，弹窗那层标题、全屏、关闭按钮都不能再出现。
		expect(screen.queryByRole("button", { name: "全屏" })).toBeNull();
		expect(screen.queryByRole("button", { name: "退出全屏" })).toBeNull();
		expect(screen.queryByRole("button", { name: "关闭弹窗" })).toBeNull();
	});

	it("只有老引擎数据时也进工作台，老配置原样留着", () => {
		const legacy = { version: 1, plans: [{ id: "plan_1" }] };
		mount({ params: { director: legacy, prompt: "旧提示词" } });
		expect(screen.getByTestId("director-stage-shell")).toBeTruthy();
	});

	it("数据真读不出来时进错误页，且原文可见、不被改写", () => {
		const broken = { version: 1, project: { plans: [{ id: "p1" }] } };
		const { onConfigChange } = mount({ params: { directorStage: broken } });
		expect(screen.getByText(/导演台数据读取失败/)).toBeTruthy();
		expect(screen.getByText(/plans/)).toBeTruthy();
		// 打开就报错的路径绝对不能顺手写回配置。
		expect(onConfigChange).not.toHaveBeenCalled();
	});

	it("错误页同样是全屏，高度不缩水", () => {
		mount({ params: { directorStage: { version: 1, project: { plans: [] } } } });
		expect(screen.getByRole("button", { name: "退出全屏" })).toBeTruthy();
	});

	it("顶栏的退出按钮回传 onClose", () => {
		const onClose = vi.fn();
		render(
			<WorkflowDirectorStage
				node={createNode({ params: {} })}
				projectId="p-1"
				onConfigChange={vi.fn()}
				onClose={onClose}
				onAssets={vi.fn()}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "退出导演台" }));
		expect(onClose).toHaveBeenCalled();
	});

	it("读取和立即保存旧文档时保留未知字段及场景坐标", () => {
		const project = createDefaultProject();
		const oldProject = {
			...project,
			scene: {
				...project.scene,
				position: [1, 2, 3],
				rotation: [4, 5, 6],
				customScene: { note: "保留" },
			},
			objects: project.objects.map((object, index) =>
				index === 0
					? { ...object, transform: { ...object.transform, customTransform: "保留" } }
					: object,
			),
			timeline: { ...project.timeline, customTimeline: { note: "保留" } },
		};
		const document = {
			version: 1,
			updatedAt: "2026-10-28T00:00:00Z",
			customDocument: { note: "保留" },
			project: oldProject,
		};
		const legacy = { plans: ["旧计划"] };
		const { onConfigChange } = mount({
			params: { directorStage: document, director: legacy, prompt: "旧提示词" },
		});
		fireEvent.click(screen.getByRole("button", { name: "保存计划" }));
		const [config, immediate] = onConfigChange.mock.lastCall!;
		expect(immediate).toBe(true);
		expect(config.params.director).toEqual(legacy);
		expect(config.params.prompt).toBe("旧提示词");
		expect(config.params.directorStage.customDocument).toEqual(document.customDocument);
		expect(config.params.directorStage.project.scene).toMatchObject(oldProject.scene);
		expect(config.params.directorStage.project.objects[0].transform.customTransform).toBe("保留");
		expect(config.params.directorStage.project.timeline.customTimeline).toEqual({ note: "保留" });
	});
});

describe("老引擎数据迁移", () => {
	const legacyDirector = {
		version: 1,
		objects: [
			{
				id: "obj-1",
				name: "主角",
				shape: "mannequin",
				color: "#c7a77b",
				position: [1, 0, 2],
				rotation: [0, 0, 0],
				scale: [1, 1, 1],
			},
		],
		camera: { position: [3, 2.2, 4], target: [0, 0.9, 0], fov: 50 },
		settings: { aspect: 1.78, grid: true, sky: true },
		plans: [],
		selectedPlanId: "",
	};

	it("只有旧键时进工作台并告知已还原", () => {
		mount({ params: { director: legacyDirector, prompt: "旧提示词" } });
		expect(screen.getByTestId("director-stage-shell")).toBeTruthy();
		expect(screen.getByText(/已从旧版导演台还原/)).toBeTruthy();
		expect(screen.queryByText(/导演台数据读取失败/)).toBeNull();
	});

	it("没有旧数据时不显示还原提示", () => {
		mount({ params: {} });
		expect(screen.queryByText(/已从旧版导演台还原/)).toBeNull();
	});

	it("空数据再也不会报「导演台数据为空」", () => {
		mount({});
		expect(screen.queryByText(/导演台数据为空/)).toBeNull();
		expect(screen.getByTestId("director-stage-shell")).toBeTruthy();
	});
});
