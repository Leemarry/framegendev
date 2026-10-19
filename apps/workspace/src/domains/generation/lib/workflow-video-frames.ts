import type { WorkflowGraph, WorkflowNode } from "./workflow-schema-v4";
import { resolveWorkflowOutput } from "./workflow-node-output";

/**
 * Video generation modes, ported from Toonflow's `videoGenerationNode`.
 *
 * Toonflow keeps no separate frame inputs: connected/referenced images are
 * mapped onto first/last frame by their order, and the mode decides how many
 * images are required and how they are interpreted.
 */
export type WorkflowVideoMode =
	| "text"
	| "singleImage"
	| "startEndRequired"
	| "endFrameOptional"
	| "startFrameOptional"
	| "mixed";

export const workflowVideoModeLabels: Record<WorkflowVideoMode, string> = {
	text: "文生视频",
	singleImage: "单图参考",
	startEndRequired: "首尾帧必填",
	endFrameOptional: "尾帧可选",
	startFrameOptional: "首帧可选",
	mixed: "混合参考",
};

/** Modes that consume images as first/last frames instead of plain references. */
const frameModes: ReadonlySet<WorkflowVideoMode> = new Set([
	"startEndRequired",
	"endFrameOptional",
	"startFrameOptional",
]);

export const isWorkflowVideoFrameMode = (mode: WorkflowVideoMode) => frameModes.has(mode);

/**
 * How many images the mode needs. `undefined` means "any number, used as
 * plain references". Ported from Toonflow's mode compatibility matrix.
 */
export const workflowVideoModeLimits: Partial<
	Record<WorkflowVideoMode, { min: number; max: number }>
> = {
	text: { min: 0, max: 0 },
	singleImage: { min: 1, max: 1 },
	startEndRequired: { min: 1, max: 2 },
	endFrameOptional: { min: 1, max: 2 },
	startFrameOptional: { min: 1, max: 2 },
};

const modeOrder: WorkflowVideoMode[] = [
	"startEndRequired",
	"endFrameOptional",
	"startFrameOptional",
	"singleImage",
	"mixed",
	"text",
];

/**
 * Pick the best mode for the number of connected images.
 *
 * Mirrors Toonflow: with 0 images a pure text request, 1 image a single
 * reference, 2+ images a first/last frame pair (or mixed references when the
 * model does not declare frame modes).
 */
export function preferredWorkflowVideoMode(
	imageCount: number,
	available: WorkflowVideoMode[] = modeOrder,
): WorkflowVideoMode {
	const allowed = new Set(available);
	if (imageCount === 0) return allowed.has("text") ? "text" : (available[0] ?? "text");
	if (imageCount === 1) {
		if (allowed.has("singleImage")) return "singleImage";
		if (allowed.has("startFrameOptional")) return "startFrameOptional";
		if (allowed.has("startEndRequired")) return "startEndRequired";
		return available[0] ?? "singleImage";
	}
	if (allowed.has("startEndRequired")) return "startEndRequired";
	if (allowed.has("mixed")) return "mixed";
	if (allowed.has("singleImage")) return "singleImage";
	return available[0] ?? "mixed";
}

/** Connected image sources for a node, ordered the way the user wired them. */
export function workflowVideoImages(graph: WorkflowGraph, node: WorkflowNode) {
	return graph.edges
		.filter((edge) => edge.target === node.id)
		.map((edge) => {
			const { output, assetId } = resolveWorkflowOutput(graph, edge.source, edge.sourceHandle);
			const source = graph.nodes.find((item) => item.id === edge.source);
			return { edge, output, assetId, source };
		})
		.filter(
			(item) =>
				item.output &&
				item.output.dataType === "IMAGE" &&
				typeof item.output.value === "string" &&
				item.output.value.trim() !== "",
		);
}

/**
 * Resolve which connected image is the first frame and which is the last.
 *
 * Ported from Toonflow `videoGenerationNode/src/index.vue`:
 * - frame modes only;
 * - `startFrameOptional` with a single image treats it as the LAST frame;
 * - otherwise image #0 is the first frame and image #1 the last frame.
 */
export function resolveWorkflowVideoFrames(
	mode: WorkflowVideoMode,
	images: Array<{ output?: { value: unknown } | undefined }>,
): { firstFrame?: string; lastFrame?: string } {
	if (!isWorkflowVideoFrameMode(mode)) return {};
	const url = (index: number) => {
		const value = images[index]?.output?.value;
		return typeof value === "string" && value.trim() ? value : undefined;
	};
	const firstFrame = mode !== "startFrameOptional" || images.length > 1 ? url(0) : undefined;
	const lastIndex = mode === "startFrameOptional" && images.length === 1 ? 0 : 1;
	return { firstFrame, lastFrame: url(lastIndex) };
}

/**
 * Order reference URLs so the provider receives frames in the documented
 * order. Volcengine tags every image as `reference_image`, so order is the
 * only signal; first frame must come before the last frame.
 */
export function orderWorkflowVideoReferences(
	urls: string[],
	frames: { firstFrame?: string; lastFrame?: string },
): string[] {
	const ordered: string[] = [];
	const push = (url?: string) => {
		if (url && !ordered.includes(url)) ordered.push(url);
	};
	push(frames.firstFrame);
	push(frames.lastFrame);
	for (const url of urls) push(url);
	return ordered;
}
