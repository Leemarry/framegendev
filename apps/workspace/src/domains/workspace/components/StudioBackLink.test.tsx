import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StudioBackLink } from "./StudioBackLink";
import { useWorkModeStore } from "@/lib/stores/work-mode";

const LocationProbe = () => {
	const location = useLocation();
	return <p data-testid="location">{location.pathname}</p>;
};

const renderAt = (path: string, element: React.ReactNode) =>
	render(
		<MemoryRouter initialEntries={[path]}>
			{element}
			<LocationProbe />
		</MemoryRouter>,
	);

describe("StudioBackLink", () => {
	beforeEach(() => {
		useWorkModeStore.setState({ mode: "studio" });
	});
	afterEach(cleanup);

	it("工具页返回创作首页", () => {
		renderAt("/style-reverse", <StudioBackLink />);

		fireEvent.click(screen.getByRole("button", { name: /返回创作/ }));

		expect(screen.getByTestId("location").textContent).toBe("/toolbox");
	});

	it("创作首页返回项目管理并切回 agent 模式", () => {
		renderAt("/toolbox", <StudioBackLink to="projects" />);

		fireEvent.click(screen.getByRole("button", { name: /返回项目管理/ }));

		expect(screen.getByTestId("location").textContent).toBe("/");
		expect(useWorkModeStore.getState().mode).toBe("agent");
	});
});
