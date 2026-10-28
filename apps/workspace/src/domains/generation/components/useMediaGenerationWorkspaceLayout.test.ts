import { act, renderHook, waitFor } from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUIPreferencesStore } from "@/shared/stores/ui-preferences";
import { useMediaGenerationWorkspaceLayout } from "./useMediaGenerationWorkspaceLayout";

const createWorkspaceRef = (height: number): React.RefObject<HTMLFormElement | null> => {
	const element = document.createElement("form");
	vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
		bottom: height,
		height,
		left: 0,
		right: 1200,
		top: 0,
		width: 1200,
		x: 0,
		y: 0,
		toJSON: () => ({}),
	} as DOMRect);

	return { current: element };
};

describe("useMediaGenerationWorkspaceLayout", () => {
	beforeEach(() => {
		useUIPreferencesStore.setState({
			generationInputPanelHeight: 300,
			generationInputPanelHeightCustomized: false,
		});
	});

	it("defaults the prompt panel to 68% of the workspace height", async () => {
		const { result } = renderHook(() =>
			useMediaGenerationWorkspaceLayout({ workspaceRef: createWorkspaceRef(1000) }),
		);

		await waitFor(() => {
			expect(result.current.inputPanelHeight).toBe(680);
		});
	});

	it("keeps a customized prompt height instead of resetting to the default ratio", async () => {
		useUIPreferencesStore.setState({
			generationInputPanelHeight: 520,
			generationInputPanelHeightCustomized: true,
		});
		const { result } = renderHook(() =>
			useMediaGenerationWorkspaceLayout({ workspaceRef: createWorkspaceRef(1000) }),
		);

		await waitFor(() => {
			expect(result.current.inputPanelHeight).toBe(520);
		});
	});

	it("toggles the dedicated prompt expansion mode", () => {
		const { result } = renderHook(() =>
			useMediaGenerationWorkspaceLayout({ workspaceRef: createWorkspaceRef(1000) }),
		);

		act(() => result.current.togglePromptExpanded());

		expect(result.current.promptExpanded).toBe(true);
	});
});
