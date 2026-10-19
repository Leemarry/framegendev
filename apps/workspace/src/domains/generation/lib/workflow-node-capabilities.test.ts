import { describe, expect, it } from "vitest";
import {
	getNodeCapability,
	nodeCapabilities,
	nodeMediaKindOf,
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
	it("declares every known node type once, keyed by its own type", () => {
		for (const [type, capability] of Object.entries(nodeCapabilities)) {
			expect(capability.type).toBe(type);
			expect(capability.label.length).toBeGreaterThan(0);
			expect(capability.noun.length).toBeGreaterThan(0);
		}
	});

	it("covers all eight node kinds the canvas offers", () => {
		for (const type of [
			"textNode",
			"imageNode",
			"videoNode",
			"audioNode",
			"imageGeneration",
			"videoGeneration",
			"audioGeneration",
			"director3D",
		]) {
			expect(nodeCapabilities[type]).toBeDefined();
		}
	});

	it("falls back to a generic capability for unknown types", () => {
		const unknown = getNodeCapability("someImportedPluginNode");
		expect(unknown.label).toBe("节点");
		expect(unknown.tools).toEqual([]);
	});
});

describe("resolveNodeCapabilities", () => {
	it("offers frame capture only when a video is present", () => {
		const withVideo = resolveNodeCapabilities({ type: "videoGeneration", outputKind: "video" });
		expect(withVideo.tools).toContain("captureFirst");
		expect(withVideo.tools).toContain("captureLast");
		const withoutVideo = resolveNodeCapabilities({
			type: "videoGeneration",
			outputKind: "image",
		});
		expect(withoutVideo.tools).not.toContain("captureFirst");
		expect(withoutVideo.tools).not.toContain("captureLast");
	});

	it("gives image nodes and image generators the same image tools", () => {
		// A generated image and an uploaded image are the same node capability set.
		for (const type of ["imageNode", "imageGeneration"]) {
			const tools = resolveNodeCapabilities({ type, outputKind: "image" }).tools;
			expect(tools).toContain("panorama");
			expect(tools).toContain("imageTools");
		}
	});

	it("enables the frame picker only where frames exist", () => {
		expect(nodeCapabilities.videoNode.framePicker).toBe(true);
		expect(nodeCapabilities.videoGeneration.framePicker).toBe(true);
		expect(nodeCapabilities.imageNode.framePicker).toBeFalsy();
		expect(nodeCapabilities.audioNode.framePicker).toBeFalsy();
		expect(nodeCapabilities.textNode.framePicker).toBeFalsy();
	});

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

	it("keeps universal actions on every node, including unknown ones", () => {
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

	it("never shows a tool outside its declared output kinds", () => {
		for (const [type, capability] of Object.entries(nodeCapabilities)) {
			for (const kind of ["text", "image", "video", "audio"] as const) {
				const tools = resolveNodeCapabilities({ type, outputKind: kind }).tools;
				for (const tool of tools) {
					const definition = capability.tools.includes(tool)
						? capability.tools.find((item) => item === tool)
						: undefined;
					expect(definition).toBeDefined();
				}
			}
		}
	});

	it("supports a brand-new node type without new code paths", () => {
		const special = resolveNodeCapabilities({ type: "futureSpecialNode", outputKind: "audio" });
		expect(special.tools).toEqual([]);
		expect(special.common.saveToLibrary).toBe(true);
	});
});

describe("nodeMediaKindOf", () => {
	it("picks the asset kind from the declared ports", () => {
		expect(nodeMediaKindOf("imageNode")).toBe("image");
		expect(nodeMediaKindOf("videoNode")).toBe("video");
		expect(nodeMediaKindOf("audioNode")).toBe("audio");
	});

	it("follows the produced kind for generators", () => {
		expect(nodeMediaKindOf("imageGeneration")).toBe("image");
		expect(nodeMediaKindOf("videoGeneration")).toBe("video");
		expect(nodeMediaKindOf("audioGeneration")).toBe("audio");
	});
});

describe("generation and connection declarations", () => {
	it("marks exactly the generating nodes with a settings kind", () => {
		const generators = Object.values(nodeCapabilities)
			.filter((item) => item.settingsKind)
			.map((item) => item.type)
			.sort();
		expect(generators).toEqual([
			"audioGeneration",
			"imageGeneration",
			"textNode",
			"videoGeneration",
		]);
	});

	it("limits single references only where the model requires it", () => {
		expect(getNodeCapability("audioGeneration").singleReferenceOf).toEqual(["IMAGE", "AUDIO"]);
		expect(getNodeCapability("videoGeneration").singleReferenceOf).toBeUndefined();
		expect(getNodeCapability("imageGeneration").singleReferenceOf).toBeUndefined();
	});

	it("keeps legacy nodes out of the creation menu but able to read old data", () => {
		const legacy = Object.values(nodeCapabilities).filter((item) => item.legacy);
		expect(legacy.map((item) => item.type).sort()).toEqual([
			"imageInpaint",
			"videoExtractAudio",
			"videoExtractFrame",
			"videoTrim",
		]);
		for (const item of legacy) expect(item.handles.length).toBeGreaterThan(0);
	});
});
