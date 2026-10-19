import type { NodeDataType } from "./workflow-schema-v4";

/**
 * Node capabilities, declared once.
 *
 * Every canvas node — text, image, video, audio, image/video/audio generation,
 * 3D director and any future special node — is rendered by the SAME
 * `WorkflowNodeView`. Which buttons and panels appear is decided by this
 * registry, keyed on what the node can produce or consume (`dataType`) plus a
 * few explicit node-level flags, never by hardcoded per-type branches.
 *
 * Adding a special node type means adding a row here, not a new component.
 */

/** Media kinds a node can output, plus text. Mirrors Toonflow's node handles. */
export type NodeOutputKind = "text" | "image" | "video" | "audio";

export const nodeOutputKindOfDataType = (
	dataType: NodeDataType | undefined,
): NodeOutputKind | undefined => {
	switch (dataType) {
		case "IMAGE":
			return "image";
		case "VIDEO":
			return "video";
		case "AUDIO":
			return "audio";
		case "TEXT":
		case "STRING":
			return "text";
		default:
			return undefined;
	}
};

/** Universal actions every node offers. */
export interface CommonNodeActions {
	saveToLibrary: boolean;
	replace: boolean;
	copy: boolean;
	duplicate: boolean;
	download: boolean;
	preview: boolean;
	rename: boolean;
}

/**
 * Capability declaration for one output kind.
 *
 * `tools` are the kind-specific toolbar entries; each maps to a state the node
 * view opens (a dialog, an editor, or an immediate action).
 */
export const nodeKindCapabilities: Record<
	NodeOutputKind,
	{
		/** Toolbar tools, in display order. */
		tools: readonly string[];
		/** Panels that can be opened while this output kind is selected. */
		panels: readonly string[];
		/** Whether the enlarged view can pick/preview frames. */
		framePicker: boolean;
	}
> = {
	text: {
		tools: ["editText"],
		panels: ["promptEditor"],
		framePicker: false,
	},
	image: {
		tools: ["panorama", "imageTools", "mark", "grid", "crop"],
		panels: ["panorama", "imageTools", "mediaTools"],
		framePicker: false,
	},
	video: {
		tools: ["trim", "extractAudio", "separate", "captureFirst", "captureLast", "captureCurrent"],
		panels: ["avTools", "framePicker"],
		framePicker: true,
	},
	audio: {
		tools: ["speed", "audioEditor"],
		panels: ["avTools", "audioEditor"],
		framePicker: false,
	},
};

const defaultCommonActions: CommonNodeActions = {
	saveToLibrary: true,
	replace: false,
	copy: true,
	duplicate: true,
	download: true,
	preview: true,
	rename: true,
};

/**
 * Resolve the full capability set of a node.
 *
 * - `outputKind` drives which tools show; an empty node simply shows none.
 * - `replace` is only meaningful for asset nodes (drop-in sources), which is
 *   expressed per node type rather than guessed from the output.
 */
export function resolveNodeCapabilities({
	type,
	outputKind,
}: {
	type: string;
	outputKind?: NodeOutputKind;
}): { common: CommonNodeActions; kind?: NodeOutputKind; tools: readonly string[] } {
	const assetNodes = new Set(["imageNode", "videoNode", "audioNode"]);
	const kind = outputKind;
	return {
		common: {
			...defaultCommonActions,
			replace: assetNodes.has(type),
		},
		kind,
		tools: kind ? nodeKindCapabilities[kind].tools : [],
	};
}
