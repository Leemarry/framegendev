export interface WorkflowMediaSize {
	width: number;
	height: number;
}

/** Fit visual outputs into a shared canvas footprint without cropping. */
export function workflowMediaLayout(size: WorkflowMediaSize) {
	const { width, height } = size;
	if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
		return undefined;
	}
	const scale = Math.min(420 / width, 360 / height, 1);
	return {
		// Extreme ratios still need room for the title, handles and playback controls.
		width: Math.max(160, width * scale),
		height: Math.max(80, height * scale),
	};
}
