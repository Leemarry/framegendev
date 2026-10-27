import { describe, expect, it } from "vitest";
import {
	getNodeCapability,
	isGenerationNodeType,
	listManageableNodeTools,
	nodeCapabilities,
	nodeContentKind,
	nodeMediaKindOf,
	nodeOutputKindOfDataType,
	nodeTools,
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

	it("recognizes generation nodes by their settings kind", () => {
		expect(isGenerationNodeType("textNode")).toBe(true);
		expect(isGenerationNodeType("imageGeneration")).toBe(true);
		expect(isGenerationNodeType("videoGeneration")).toBe(true);
		expect(isGenerationNodeType("audioGeneration")).toBe(true);
		expect(isGenerationNodeType("imageNode")).toBe(false);
		expect(isGenerationNodeType("canvasGroup")).toBe(false);
	});
});

describe("resolveNodeCapabilities", () => {
	it("keeps every declared tool but only enables the ones whose output exists", () => {
		const withVideo = resolveNodeCapabilities({ type: "videoGeneration", outputKind: "video" });
		expect(withVideo.tools.map((tool) => tool.id)).toContain("captureFirst");
		expect(withVideo.tools.find((tool) => tool.id === "captureFirst")?.enabled).toBe(true);
		const withoutVideo = resolveNodeCapabilities({
			type: "videoGeneration",
			outputKind: "image",
		});
		// 空节点仍列出完整功能清单，只是置灰，和 Toonflow 一致。
		expect(withoutVideo.tools.map((tool) => tool.id)).toContain("captureFirst");
		expect(withoutVideo.tools.find((tool) => tool.id === "captureFirst")?.enabled).toBe(false);
	});

	it("still lists the complete toolset for a node with no output at all", () => {
		const result = resolveNodeCapabilities({ type: "videoGeneration" });
		expect(result.kind).toBeUndefined();
		expect(result.tools.map((tool) => tool.id)).toContain("trim");
		expect(result.tools.map((tool) => tool.id)).toContain("captureLast");
		// 不依赖输出的工具（编辑文本、打开导演台）永远可用。
		expect(
			resolveNodeCapabilities({ type: "director3D" }).tools.find(
				(tool) => tool.id === "openDirector",
			)?.enabled,
		).toBe(true);
	});

	it("gives image nodes and image generators the same image tools", () => {
		// A generated image and an uploaded image are the same node capability set.
		for (const type of ["imageNode", "imageGeneration"]) {
			const tools = resolveNodeCapabilities({ type, outputKind: "image" }).tools;
			const ids = tools.map((tool) => tool.id);
			for (const id of ["panorama", "panoramaImage", "inpaint", "lighting", "angle"])
				expect(ids).toContain(id);
			for (const id of ["grid", "mark", "crop"]) expect(ids).toContain(id);
			expect(tools.every((tool) => tool.enabled)).toBe(true);
		}
	});

	it("offers 历史记录 only on generators, like the official top bar", () => {
		// 官方 mediaHistory 只挂在 imageGeneration / videoGeneration 上。
		for (const type of ["imageGeneration", "videoGeneration"]) {
			const ids = resolveNodeCapabilities({ type }).tools.map((tool) => tool.id);
			expect(ids).toContain("history");
		}
		for (const type of ["imageNode", "videoNode", "audioNode", "textNode"]) {
			const ids = resolveNodeCapabilities({ type }).tools.map((tool) => tool.id);
			expect(ids).not.toContain("history");
		}
	});

	it("offers 超分 on image and video nodes only", () => {
		for (const type of ["imageNode", "videoNode", "imageGeneration", "videoGeneration"]) {
			expect(resolveNodeCapabilities({ type }).tools.map((tool) => tool.id)).toContain("upscale");
		}
		for (const type of ["textNode", "audioNode", "audioGeneration", "director3D"]) {
			expect(resolveNodeCapabilities({ type }).tools.map((tool) => tool.id)).not.toContain(
				"upscale",
			);
		}
	});

	it("enables 超分 only when the node holds an image or a video", () => {
		const image = resolveNodeCapabilities({ type: "imageNode", outputKind: "image" }).tools;
		expect(image.find((tool) => tool.id === "upscale")?.enabled).toBe(true);
		const empty = resolveNodeCapabilities({ type: "imageNode" }).tools;
		expect(empty.find((tool) => tool.id === "upscale")?.enabled).toBe(false);
	});

	it("keeps declaration order and only menus what the official UI menus", () => {
		// 顺序沿用节点声明（等于官方 topActions 顺序），视图不再重排。
		const image = resolveNodeCapabilities({ type: "imageNode", outputKind: "image" }).tools;
		expect(image.map((tool) => tool.id)).toEqual([
			"panorama",
			"panoramaImage",
			"inpaint",
			"lighting",
			"angle",
			"grid",
			"crop",
			"upscale",
			"mark",
		]);
		// 官方只有视频节点的「截帧」是下拉。
		expect(image.every((tool) => tool.group === "inline")).toBe(true);
		const video = resolveNodeCapabilities({ type: "videoNode", outputKind: "video" }).tools;
		expect(video.filter((tool) => tool.group === "menu").map((tool) => tool.id)).toEqual([
			"captureCurrent",
			"captureFirst",
			"captureLast",
		]);
	});

	it("enables the frame picker only where frames exist", () => {
		expect(nodeCapabilities.videoNode.framePicker).toBe(true);
		expect(nodeCapabilities.videoGeneration.framePicker).toBe(true);
		expect(nodeCapabilities.imageNode.framePicker).toBeFalsy();
		expect(nodeCapabilities.audioNode.framePicker).toBeFalsy();
		expect(nodeCapabilities.textNode.framePicker).toBeFalsy();
	});

	it("lets every media node replace its source, material or generated", () => {
		// Toonflow 的素材节点和生成节点都有「替换{名词}」。
		for (const type of [
			"imageNode",
			"videoNode",
			"audioNode",
			"imageGeneration",
			"videoGeneration",
			"audioGeneration",
		]) {
			expect(resolveNodeCapabilities({ type, outputKind: "image" }).common.replace).toBe(true);
		}
	});

	it("does not offer replacement on nodes without media output", () => {
		for (const type of ["textNode", "director3D"]) {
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

	it("never declares a tool whose required kind disagrees with the node content", () => {
		for (const [type, capability] of Object.entries(nodeCapabilities)) {
			const contentKind = nodeContentKind(capability);
			for (const id of capability.tools) {
				const definition = nodeTools[id];
				expect(definition).toBeDefined();
				if (!definition.appliesTo.length) continue;
				expect(definition.appliesTo).toContain(contentKind);
			}
			// 节点声明的工具 id 必须都在注册表里，视图才分发得到实现。
			expect(
				resolveNodeCapabilities({ type })
					.tools.map((tool) => tool.id)
					.sort(),
			).toEqual([...capability.tools].sort());
		}
	});

	it("supports a brand-new node type without new code paths", () => {
		const special = resolveNodeCapabilities({ type: "futureSpecialNode", outputKind: "audio" });
		expect(special.tools).toEqual([]);
		expect(special.common.saveToLibrary).toBe(true);
	});

	it("在设置里禁用的能力不再出现在工具栏上", () => {
		const ids = (disabledTools?: string[]) =>
			resolveNodeCapabilities({ type: "videoNode", outputKind: "video", disabledTools }).tools.map(
				(tool) => tool.id,
			);

		expect(ids()).toContain("upscale");
		expect(ids(["upscale"])).not.toContain("upscale");
		// 只影响被禁用的那一个，其余工具照旧。
		expect(ids(["upscale"])).toContain("trim");
		// 默认不传时全开，老调用点不需要改。
		expect(ids([])).toContain("upscale");
	});
});

describe("listManageableNodeTools", () => {
	it("列出画布工具，包含超分", () => {
		const ids = listManageableNodeTools().map((tool) => tool.id);
		expect(ids).toContain("upscale");
		expect(ids).toContain("mark");
	});

	it("不含任何平台默认节点类型，只列能力", () => {
		const ids = listManageableNodeTools().map((tool) => String(tool.id));
		for (const type of ["textNode", "imageNode", "videoNode", "imageGeneration", "director3D"]) {
			expect(ids).not.toContain(type);
		}
	});

	it("每一项都带可读标签，设置页不用自己维护文案", () => {
		for (const tool of listManageableNodeTools()) {
			expect(tool.label.length).toBeGreaterThan(0);
			expect(nodeTools[tool.id]).toBeDefined();
		}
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

describe("导演台端口", () => {
	it("导演台同时给出截图与视频两个输出，下游才知道引用的是哪一种", () => {
		const handles = getNodeCapability("director3D").handles;
		const sources = handles.filter((handle) => handle.type === "source");
		expect(sources.map((handle) => handle.id)).toEqual(["capture", "video"]);
		expect(sources.map((handle) => handle.dataType)).toEqual(["IMAGE", "VIDEO"]);
		// 入边仍然只有一条多类型参考口，图片/视频/文本都能进来。
		const targets = handles.filter((handle) => handle.type === "target");
		expect(targets.map((handle) => handle.id)).toEqual(["in"]);
	});
});

describe("超分档位", () => {
	const upscaleChoices = (kind: "image" | "video") =>
		resolveNodeCapabilities({
			type: kind === "video" ? "videoNode" : "imageNode",
			outputKind: kind,
		}).tools.find((tool) => tool.id === "upscale")?.choices;

	it("图片两档都可用", () => {
		expect(upscaleChoices("image")?.map((choice) => choice.factor)).toEqual([2, 4]);
		// 图片没有速度档位，mode 不该出现。
		expect(upscaleChoices("image")?.every((choice) => choice.mode === undefined)).toBe(true);
	});

	// 实测（720P→1440P，8G）：逐帧 2× 1.8–1.9 秒/帧、4× 8.7 秒/帧，FlashVSR 44.7–51.8 秒/帧。
	// 默认给快速档；高质量档保留但要用户明确选；视频 4× 只留快速档（FlashVSR 4× 停不下来）。
	it("视频给快速两档 + 高质量 2×", () => {
		expect(upscaleChoices("video")?.map((choice) => `${choice.mode}-${choice.factor}`)).toEqual([
			"fast-2",
			"fast-4",
			"quality-2",
		]);
	});
});
