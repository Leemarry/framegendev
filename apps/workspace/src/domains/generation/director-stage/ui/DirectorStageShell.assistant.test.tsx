import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { createDefaultProject, type DirectorProject } from "../model/document";
import { addGeometry } from "../state/project-operations";
import { DirectorStageShell } from "./DirectorStageShell";

vi.mock("../api/plan", () => ({
	generateDirectorScenePlan: vi.fn().mockResolvedValue({
		summary: "人物走动，镜头推近",
		plan: {
			characters: [
				{
					name: "角色1",
					keyframes: [
						{ time: 0, position: [0, 0, 0], pose: "walk" },
						{ time: 2, position: [2, 0, 0], pose: "walk-opposite" },
					],
				},
			],
			props: [],
			cameras: [
				{
					name: "机位1",
					keyframes: [
						{ time: 0, position: [0, 1.55, 5] },
						{ time: 2, position: [0, 1.55, 3] },
					],
				},
			],
		},
	}),
}));

vi.mock("./DirectorStageViewport", () => ({
	DirectorStageViewport: ({
		project,
		view,
		animationTime,
	}: {
		project: DirectorProject;
		view: string;
		animationTime: number;
	}) => (
		<div
			data-testid="preview-viewport"
			data-view={view}
			data-time={animationTime}
			data-tracks={project.timeline.tracks.length}
		/>
	),
}));

afterEach(cleanup);

it("previews generated motion without writing, then applies it with immediate save", async () => {
	const project = addGeometry(createDefaultProject(), "box", [3, 0, 0]);
	const before = JSON.stringify(project);
	const onChange = vi.fn();
	render(
		<DirectorStageShell
			project={project}
			projectId="project"
			assistantPrompt="走到右边，镜头推近"
			onChange={onChange}
		/>,
	);
	await screen.findByText("人物走动，镜头推近");
	expect(onChange).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "预览计划" }));
	expect(screen.getByTestId("preview-viewport")).toHaveAttribute("data-view", "camera");
	expect(screen.getByRole("button", { name: "机位视角" })).toHaveAttribute("aria-pressed", "true");
	fireEvent.click(screen.getByRole("button", { name: "导演视角" }));
	expect(screen.getByTestId("preview-viewport")).toHaveAttribute("data-view", "director");
	fireEvent.click(screen.getByRole("button", { name: "机位视角" }));
	expect(
		Number(screen.getByTestId("preview-viewport").getAttribute("data-tracks")),
	).toBeGreaterThan(0);
	fireEvent.click(screen.getByRole("button", { name: "播放" }));
	await waitFor(() =>
		expect(
			Number(screen.getByTestId("preview-viewport").getAttribute("data-time")),
		).toBeGreaterThan(0),
	);
	fireEvent.click(screen.getByRole("button", { name: "暂停" }));
	fireEvent.click(screen.getByRole("button", { name: "关闭 AI 场景助手" }));
	expect(screen.getByLabelText("计划预览控制")).toBeInTheDocument();
	fireEvent.click(screen.getByRole("button", { name: "AI 场景助手" }));
	fireEvent.change(screen.getByLabelText("预览时间"), { target: { value: "2" } });
	expect(screen.getByTestId("preview-viewport")).toHaveAttribute("data-time", "2");
	expect(onChange).not.toHaveBeenCalled();
	expect(JSON.stringify(project)).toBe(before);
	fireEvent.click(screen.getByRole("button", { name: "应用到场景" }));
	await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
	const [updated, immediate] = onChange.mock.lastCall!;
	expect(immediate).toBe(true);
	expect(
		updated.timeline.tracks.some((track: { property: string }) => track.property === "pose"),
	).toBe(true);
	expect(updated.objects.map((object: { id: string }) => object.id)).toEqual(
		project.objects.map((object) => object.id),
	);
});
