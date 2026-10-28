import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { clampNumber } from "@/domains/generation/components/mediaGenerationHelpers";
import { useUIPreferencesStore } from "@/shared/stores/ui-preferences";

const inputPanelDefaultHeight = 300;
const inputPanelDefaultRatio = 0.68;
export const inputPanelMinHeight = 220;
const resultPanelMinHeight = 120;

export const resizeHandleHeight = 10;
export const historyResizeHandleWidth = 1;
export const resizeKeyboardStep = 24;
export const historyPanelWidth = {
	default: 380,
	max: 520,
	min: 280,
	resultMin: 480,
	storageKey: "generation.historyPanelWidth",
} as const;

export const useMediaGenerationWorkspaceLayout = ({
	workspaceRef,
}: {
	workspaceRef: React.RefObject<HTMLFormElement | null>;
}) => {
	const setStoredHistoryWidth = useUIPreferencesStore(
		(state) => state.setGenerationHistoryPanelWidth,
	);
	const setStoredInputPanelHeight = useUIPreferencesStore(
		(state) => state.setGenerationInputPanelHeight,
	);
	const [inputPanelHeight, setInputPanelHeight] = useState(() => readInputPanelHeightPreference());
	const [inputPanelHeightCustomized, setInputPanelHeightCustomized] = useState(
		() => useUIPreferencesStore.getState().generationInputPanelHeightCustomized,
	);
	const inputPanelHeightCustomizedRef = useRef(inputPanelHeightCustomized);
	inputPanelHeightCustomizedRef.current = inputPanelHeightCustomized;
	const [historyWidth, setHistoryWidth] = useState(() => readHistoryPanelWidthPreference());
	const [promptExpanded, setPromptExpanded] = useState(false);
	const [workspaceHeight, setWorkspaceHeight] = useState(0);

	const clampInputPanelHeight = useCallback(
		(height: number, paneHeight?: number) => {
			const measuredPaneHeight =
				paneHeight ?? workspaceRef.current?.getBoundingClientRect().height ?? 0;
			if (measuredPaneHeight <= 0) return Math.max(inputPanelMinHeight, height);

			const maxHeight = Math.max(
				inputPanelMinHeight,
				measuredPaneHeight - resultPanelMinHeight - resizeHandleHeight,
			);
			return Math.min(Math.max(height, inputPanelMinHeight), maxHeight);
		},
		[workspaceRef],
	);

	const inputPanelMaxHeight = Math.max(
		inputPanelMinHeight,
		workspaceHeight - resultPanelMinHeight - resizeHandleHeight,
	);
	const togglePromptExpanded = useCallback(() => setPromptExpanded((value) => !value), []);

	const clampHistoryWidth = useCallback(
		(width: number, containerWidth?: number) => {
			const measuredContainerWidth =
				containerWidth ?? workspaceRef.current?.getBoundingClientRect().width ?? 0;
			const responsiveMax =
				measuredContainerWidth > 0
					? Math.min(
							historyPanelWidth.max,
							measuredContainerWidth - historyPanelWidth.resultMin - historyResizeHandleWidth,
						)
					: historyPanelWidth.max;
			const maxWidth = Math.max(historyPanelWidth.min, responsiveMax);

			return clampNumber(width, historyPanelWidth.min, maxWidth);
		},
		[workspaceRef],
	);

	useEffect(() => {
		setStoredHistoryWidth(historyWidth);
	}, [historyWidth, setStoredHistoryWidth]);

	useEffect(() => {
		setStoredInputPanelHeight(inputPanelHeight, inputPanelHeightCustomized);
	}, [inputPanelHeight, inputPanelHeightCustomized, setStoredInputPanelHeight]);

	useEffect(() => {
		const clampToContainer = () => {
			setHistoryWidth((width) => clampHistoryWidth(width));
		};

		clampToContainer();
		window.addEventListener("resize", clampToContainer);
		return () => window.removeEventListener("resize", clampToContainer);
	}, [clampHistoryWidth]);

	useEffect(() => {
		const clampToContainer = () => {
			setInputPanelHeight((height) => clampInputPanelHeight(height));
		};

		clampToContainer();
		window.addEventListener("resize", clampToContainer);
		return () => window.removeEventListener("resize", clampToContainer);
	}, [clampInputPanelHeight]);

	useEffect(() => {
		const element = workspaceRef.current;
		if (!element) return;

		const updateWorkspaceHeight = () => {
			const measuredHeight = element.getBoundingClientRect().height;
			setWorkspaceHeight(measuredHeight);
			if (!inputPanelHeightCustomizedRef.current && measuredHeight > 0) {
				setInputPanelHeight(
					clampInputPanelHeight(measuredHeight * inputPanelDefaultRatio, measuredHeight),
				);
			}
		};
		updateWorkspaceHeight();
		window.addEventListener("resize", updateWorkspaceHeight);

		const observer =
			typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateWorkspaceHeight);
		observer?.observe(element);

		return () => {
			window.removeEventListener("resize", updateWorkspaceHeight);
			observer?.disconnect();
		};
	}, [clampInputPanelHeight, workspaceRef]);

	const startHistoryResize = useCallback(
		(event: React.PointerEvent<HTMLDivElement>) => {
			const workspace = workspaceRef.current;
			if (!workspace) return;

			event.preventDefault();
			const startX = event.clientX;
			const startWidth = historyWidth;
			const containerWidth = workspace.getBoundingClientRect().width;
			const previousCursor = document.body.style.cursor;
			const previousUserSelect = document.body.style.userSelect;

			document.body.style.cursor = "col-resize";
			document.body.style.userSelect = "none";

			const resize = (moveEvent: PointerEvent) => {
				setHistoryWidth(clampHistoryWidth(startWidth + moveEvent.clientX - startX, containerWidth));
			};
			const stopResize = () => {
				document.body.style.cursor = previousCursor;
				document.body.style.userSelect = previousUserSelect;
				window.removeEventListener("pointermove", resize);
				window.removeEventListener("pointerup", stopResize);
				window.removeEventListener("pointercancel", stopResize);
			};

			window.addEventListener("pointermove", resize);
			window.addEventListener("pointerup", stopResize);
			window.addEventListener("pointercancel", stopResize);
		},
		[clampHistoryWidth, historyWidth, workspaceRef],
	);

	const startInputPanelResize = useCallback(
		(event: React.PointerEvent<HTMLDivElement>) => {
			const workspace = workspaceRef.current;
			if (!workspace) return;

			event.preventDefault();
			setInputPanelHeightCustomized(true);
			const startY = event.clientY;
			const startHeight = inputPanelHeight;
			const paneHeight = workspace.getBoundingClientRect().height;
			const previousCursor = document.body.style.cursor;
			const previousUserSelect = document.body.style.userSelect;

			document.body.style.cursor = "row-resize";
			document.body.style.userSelect = "none";

			const resize = (moveEvent: PointerEvent) => {
				setInputPanelHeight(
					clampInputPanelHeight(startHeight + startY - moveEvent.clientY, paneHeight),
				);
			};
			const stopResize = () => {
				document.body.style.cursor = previousCursor;
				document.body.style.userSelect = previousUserSelect;
				window.removeEventListener("pointermove", resize);
				window.removeEventListener("pointerup", stopResize);
				window.removeEventListener("pointercancel", stopResize);
			};

			window.addEventListener("pointermove", resize);
			window.addEventListener("pointerup", stopResize);
			window.addEventListener("pointercancel", stopResize);
		},
		[clampInputPanelHeight, inputPanelHeight, workspaceRef],
	);

	const nudgeHistoryWidth = useCallback(
		(delta: number) => {
			setHistoryWidth((width) => clampHistoryWidth(width + delta));
		},
		[clampHistoryWidth],
	);

	const nudgeInputPanelHeight = useCallback(
		(delta: number) => {
			setInputPanelHeightCustomized(true);
			setInputPanelHeight((height) => clampInputPanelHeight(height + delta));
		},
		[clampInputPanelHeight],
	);

	return {
		historyWidth,
		inputPanelHeight,
		inputPanelMaxHeight,
		nudgeHistoryWidth,
		nudgeInputPanelHeight,
		promptExpanded,
		startHistoryResize,
		startInputPanelResize,
		togglePromptExpanded,
	};
};

const readHistoryPanelWidthPreference = () =>
	clampNumber(
		useUIPreferencesStore.getState().generationHistoryPanelWidth,
		historyPanelWidth.min,
		historyPanelWidth.max,
	);

const readInputPanelHeightPreference = () => {
	const preferences = useUIPreferencesStore.getState();
	if (!preferences.generationInputPanelHeightCustomized) return inputPanelDefaultHeight;

	return Math.max(
		preferences.generationInputPanelHeight || inputPanelDefaultHeight,
		inputPanelMinHeight,
	);
};
