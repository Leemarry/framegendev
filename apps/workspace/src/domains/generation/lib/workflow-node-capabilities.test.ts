import { describe, expect, it } from "vitest";
import {
	nodeKindCapabilities,
	nodeOutputKindOfDataType,
	resolveNodeCapabilities,
} from "./workflow-node-capabilities";

describe("nodeOutputKindOfDataType", () => {
	it("maps canvas data types to output kinds", () => {
		expect(nodeOutputKindOfDataType("IMAGE")).toBe("image");
		expect(nodeOutputKindOfDataType("VIDEO")).toBe("video");
		expect(nodeOutputKindOfDataType("AUDIO")).toBe("audio");
		expect(nodeOutputKindOfDataType("TEXT")).toBe("text");
		expect(nodeOutputKindOfDataType("STRING")).toBe("text");
	});

	it("has no kind for an empty node", () => {
		expect(nodeOutputKindOfDataType(undefined)).toBeUndefined();
	});
});

describe("node capability registry", () => {
	it("gives every output kind a declaration", () => {
		for (const kind of ["text", "image", "video", "audio"] as const) {
			expect(nodeKindCapabilities[kind]).toBeDefined();
			expect(Array.isArray(nodeKindCapabilities[kind].tools)).toBe(true);
		}
	});

	it("offers frame capture only on video", () => {
		expect(nodeKindCapabilities.video.tools).toContain("captureFirst");
		expect(nodeKindCapabilities.video.tools).toContain("captureLast");
		expect(nodeKindCapabilities.image.tools).not.toContain("captureFirst");
		expect(nodeKindCapabilities.audio.tools).not.toContain("captureFirst");
		expect(nodeKindCapabilities.text.tools).not.toContain("captureFirst");
	});

	it("enables the frame picker only where frames exist", () => {
		expect(nodeKindCapabilities.video.framePicker).toBe(true);
		expect(nodeKindCapabilities.image.framePicker).toBe(false);
		expect(nodeKindCapabilities.audio.framePicker).toBe(false);
		expect(nodeKindCapabilities.text.framePicker).toBe(false);
	});

	it("shares the same image tools across every image-producing node", () => {
		// A generated image and an uploaded image are the same node capability set.
		expect(nodeKindCapabilities.image.tools).toContain("panorama");
		expect(nodeKindCapabilities.image.tools).toContain("crop");
	});
});

describe("resolveNodeCapabilities", () => {
	it("lets asset nodes replace their source", () => {
		for (const type of ["imageNode", "videoNode", "audioNode"]) {
			expect(resolveNodeCapabilities({ type, outputKind: "image" }).common.replace).toBe(true);
		}
	});

	it("does not offer replacement on generator nodes", () => {
		for (const type of ["imageGeneration", "videoGeneration", "audioGeneration", "textNode"]) {
			expect(resolveNodeCapabilities({ type, outputKind: "image" }).common.replace).toBe(false);
		}
	});

	it("keeps universal actions on every node", () => {
		for (const type of ["textNode", "imageNode", "videoGeneration", "director3D", "futureNode"]) {
			const { common } = resolveNodeCapabilities({ type });
			expect(common.saveToLibrary).toBe(true);
			expect(common.copy).toBe(true);
			expect(common.duplicate).toBe(true);
		}
	});

	it("shows no kind tools for a node without output", () => {
		const result = resolveNodeCapabilities({ type: "videoGeneration" });
		expect(result.tools).toEqual([]);
		expect(result.kind).toBeUndefined();
	});

	it("derives tools from the produced kind, not the node type", () => {
		// A video generator that produced a video gets the video tools...
		expect(
			resolveNodeCapabilities({ type: "videoGeneration", outputKind: "video" }).tools,
		).toContain("captureFirst");
		// ...while an image generator producing an image does not.
		expect(
			resolveNodeCapabilities({ type: "imageGeneration", outputKind: "image" }).tools,
		).not.toContain("captureFirst");
	});

	it("supports a brand-new node type without new code paths", () => {
		const special = resolveNodeCapabilities({ type: "futureSpecialNode", outputKind: "audio" });
		expect(special.tools).toEqual(nodeKindCapabilities.audio.tools);
		expect(special.common.saveToLibrary).toBe(true);
	});
});
