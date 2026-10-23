import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
	AgentSurfaceLayerProvider,
	useAgentSurfaceLayer,
} from "@/shared/components/AgentSurfaceLayer";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";

const Probe = () => {
	const marker = useAgentSurfaceLayer({});
	return <div data-testid="surface-probe" data-agent-surface-layer={marker} />;
};

describe("AgentSurfaceLayer", () => {
	afterEach(cleanup);

	it("marks popover content rendered inside an agent surface", async () => {
		render(
			<AgentSurfaceLayerProvider>
				<Popover open>
					<PopoverTrigger>打开</PopoverTrigger>
					<PopoverContent>弹层内容</PopoverContent>
				</Popover>
			</AgentSurfaceLayerProvider>,
		);

		const content = await screen.findByText("弹层内容");
		expect(content.closest("[data-agent-surface-layer]")).not.toBeNull();
	});

	it("leaves popover content unmarked outside an agent surface", async () => {
		render(
			<Popover open>
				<PopoverTrigger>打开</PopoverTrigger>
				<PopoverContent>普通弹层</PopoverContent>
			</Popover>,
		);

		const content = await screen.findByText("普通弹层");
		expect(content.closest("[data-agent-surface-layer]")).toBeNull();
	});

	it("returns an empty marker inside the provider", () => {
		const { rerender } = render(<Probe />);
		expect(screen.getByTestId("surface-probe")).not.toHaveAttribute("data-agent-surface-layer");

		rerender(
			<AgentSurfaceLayerProvider>
				<Probe />
			</AgentSurfaceLayerProvider>,
		);
		expect(screen.getByTestId("surface-probe")).toHaveAttribute("data-agent-surface-layer", "");
	});
});
