import type { WorkflowGraph, WorkflowNode } from "./workflow-schema-v4";
import { resolveWorkflowOutput } from "./workflow-node-output";
import type { GenerationParam } from "../api/generation";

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
	startEndRequired: { min: 2, max: 2 },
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
		if (allowed.has("endFrameOptional")) return "endFrameOptional";
		if (allowed.has("startFrameOptional")) return "startFrameOptional";
		if (allowed.has("startEndRequired")) return "startEndRequired";
		return available[0] ?? "singleImage";
	}
	if (imageCount === 2 && allowed.has("startEndRequired")) return "startEndRequired";
	if (allowed.has("mixed")) return "mixed";
	if (allowed.has("endFrameOptional")) return "endFrameOptional";
	if (allowed.has("startFrameOptional")) return "startFrameOptional";
	if (allowed.has("singleImage")) return "singleImage";
	return available[0] ?? "mixed";
}

/** Only explicit model declarations offer modes; reference support alone does not
 * imply support for first/last frames. Older routes keep their reference contract. */
export function workflowVideoModes(params: GenerationParam[]): WorkflowVideoMode[] {
	return (params.find((param) => param.name === "videoMode")?.options ?? [])
		.map((option) => option.value)
		.filter((value): value is WorkflowVideoMode => Object.hasOwn(workflowVideoModeLabels, value));
}

export function resolveWorkflowVideoMode(
	params: GenerationParam[],
	selected: unknown,
	imageCount: number,
): WorkflowVideoMode | undefined {
	const available = workflowVideoModes(params);
	if (!available.length) return undefined;
	const mode = available.find((value) => value === selected);
	const limit = mode ? workflowVideoModeLimits[mode] : undefined;
	if (mode && (!limit || (imageCount >= limit.min && imageCount <= limit.max))) return mode;
	return preferredWorkflowVideoMode(imageCount, available);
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
