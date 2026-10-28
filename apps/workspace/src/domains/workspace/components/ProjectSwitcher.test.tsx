import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WorkspaceProject } from "@/domains/projects/api/projects";
import { useProjectStore } from "@/domains/projects/stores";
import { ProjectSwitcher } from "./ProjectSwitcher";

const projects: WorkspaceProject[] = [
	{
		id: "project-1",
		name: "媳妇之我养全家十年",
		description: "",
		relativeDir: "project-1",
		documentCount: 12,
		createdAt: "2026-10-20T00:00:00Z",
		updatedAt: "2026-10-26T00:00:00Z",
	},
	{
		id: "project-2",
		name: "雨夜木屋",
		description: "",
		relativeDir: "project-2",
		documentCount: 3,
		createdAt: "2026-10-19T00:00:00Z",
		updatedAt: "2026-10-25T00:00:00Z",
	},
];

const LocationProbe = () => {
	const location = useLocation();
	return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
};

const SwitcherRoute = () => {
	const location = useLocation();
	const projectId = new URLSearchParams(location.search).get("projectId") ?? "";
	return (
		<>
			<ProjectSwitcher projectId={projectId} projects={projects} />
			<LocationProbe />
		</>
	);
};

const renderSwitcher = () =>
	render(
		<MemoryRouter initialEntries={["/projects?projectId=project-1"]}>
			<Routes>
				<Route path="/projects" element={<SwitcherRoute />} />
			</Routes>
		</MemoryRouter>,
	);

const openMenu = () => {
	fireEvent.pointerDown(screen.getByRole("button", { name: "切换项目" }), {
		button: 0,
		ctrlKey: false,
		pointerType: "mouse",
	});
};

beforeEach(() => {
	useProjectStore.setState({ activeProjectId: "project-1" });
});

afterEach(cleanup);

describe("ProjectSwitcher", () => {
	it("lists projects and navigates to the selected project workspace", async () => {
		renderSwitcher();
		openMenu();

		expect(await screen.findByRole("menuitem", { name: /媳妇之我养全家十年/ })).toHaveAttribute(
			"aria-current",
			"true",
		);
		fireEvent.click(screen.getByRole("menuitem", { name: /雨夜木屋/ }));

		await waitFor(() =>
			expect(screen.getByTestId("location")).toHaveTextContent("/projects?projectId=project-2"),
		);
		expect(useProjectStore.getState().activeProjectId).toBe("project-2");
	});

	it("keeps the current project selected without navigating away", async () => {
		renderSwitcher();
		openMenu();
		fireEvent.click(await screen.findByRole("menuitem", { name: /媳妇之我养全家十年/ }));

		expect(screen.getByTestId("location")).toHaveTextContent("/projects?projectId=project-1");
		expect(useProjectStore.getState().activeProjectId).toBe("project-1");
	});
});
