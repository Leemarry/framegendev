import { describe, expect, it } from "vitest";
import {
	createDirectorDocument,
	createDirectorObject,
	directorFramePair,
	parseDirectorDocument,
	recordDirectorFrame,
} from "./workflow-director";
import { createDirectorRig } from "./workflow-director-render";
import { withMediaInputs } from "./workflow-node-output";
import { connectionToNewNode } from "./workflow-canvas-editing";
import { emptyWorkflowGraphV4, getDefaultHandles } from "./workflow-schema-v4";

describe("director scene persistence and motion", () => {
	it("saves distinct poses and camera views, sorts frames, replaces at the same time, and survives JSON reload", () => {
		let doc = createDirectorDocument();
		const actor = createDirectorObject("mannequin");
		doc.objects.push(actor);
		doc = recordDirectorFrame(doc, 0);
		doc.objects[0].position = [5, 0, 0];
		doc.objects[0].pose.rightElbow = [-1, 0, 0];
		doc.camera.position = [0, 2, 8];
		doc = recordDirectorFrame(doc, 4);
		doc = recordDirectorFrame(doc, 2);
		doc = recordDirectorFrame(doc, 2);
		const restored = parseDirectorDocument(JSON.parse(JSON.stringify(doc)));
		expect(restored).toEqual(doc);
		expect(restored.plans[0].frames.map((f) => f.time)).toEqual([0, 2, 4]);
		expect(restored.plans[0].frames[0].objects[actor.id].position).toEqual([0, 0, 0]);
		expect(restored.plans[0].frames[1].objects[actor.id].pose.rightElbow).toEqual([-1, 0, 0]);
		const plan = restored.plans[0];
		expect(directorFramePair(plan, 1).alpha).toBe(0.5);
		expect(directorFramePair(plan, 99).alpha).toBe(1);
		plan.frames[1].easing = "cut";
		expect(directorFramePair(plan, 1.99).alpha).toBe(0);
		expect(directorFramePair(plan, 2).alpha).toBe(1);
	});
	it("rejects invalid generated data without changing the source", () => {
		const doc = recordDirectorFrame(createDirectorDocument(), 3);
		const original = JSON.stringify(doc);
		const changed = structuredClone(doc);
		changed.plans[0].frames[1].time = 0;
		expect(() => parseDirectorDocument(changed)).toThrow("严格递增");
		changed.plans[0].frames[1].time = 10;
		expect(() => parseDirectorDocument(changed)).toThrow();
		changed.plans[0].frames[1].time = 3;
		changed.plans[0].frames[0].objects.missing = createDirectorObject("box");
		expect(() => parseDirectorDocument(changed)).toThrow("不存在");
		expect(JSON.stringify(doc)).toBe(original);
		expect(() => parseDirectorDocument({ ...doc, camera: { ...doc.camera, fov: NaN } })).toThrow();
		expect(() =>
			parseDirectorDocument({
				...doc,
				objects: [{ ...createDirectorObject("box"), shape: "script" }],
			}),
		).toThrow();
	});
	it("keeps parent-child bones and hidden limbs when the rig is posed", () => {
		const actor = createDirectorObject("mannequin");
		actor.hiddenParts = ["leftShoulder"];
		const root = createDirectorRig(actor);
		expect(root.getObjectByName("leftElbow")?.parent?.name).toBe("leftShoulder");
		expect(root.getObjectByName("leftShoulder")?.visible).toBe(false);
		expect(root.getObjectByName("rightAnkle")?.parent?.name).toBe("rightKnee");
		expect(root.getObjectByName("rightWrist")?.position.y).toBeLessThan(0);
	});
	it("upgrades the old empty director port and supports drag-create from a text output", () => {
		const text = {
			id: "text",
			type: "textNode",
			position: { x: 0, y: 0 },
			data: { label: "文本", handles: getDefaultHandles("textNode") },
		};
		const director = {
			id: "director",
			type: "director3D",
			position: { x: 300, y: 0 },
			data: { label: "导演台", handles: [] },
		};
		const graph = withMediaInputs({ ...emptyWorkflowGraphV4(), nodes: [text, director] });
		expect(graph.nodes[1].data.handles).toHaveLength(1);
		expect(graph.nodes[1].data.handles[0].type).toBe("target");
		expect(
			connectionToNewNode(
				graph,
				{ nodeId: text.id, handleId: "output", type: "source" },
				graph.nodes[1],
			),
		).toMatchObject({ source: "text", target: "director", targetHandle: "in" });
		expect(withMediaInputs(graph)).toBe(graph);
	});
});

describe("director lighting", () => {
	const doc = () => {
		const value = createDirectorDocument();
		value.objects.push(createDirectorObject("box"));
		return recordDirectorFrame(value, 0);
	};

	it("keeps global and sun light as separate switchable sources", () => {
		const value = doc();
		value.settings.lighting = {
			globalEnabled: false,
			globalIntensity: 3,
			sunEnabled: true,
			sunColor: "#ffddaa",
			sunIntensity: 4.5,
			sunAzimuth: -120,
			sunElevation: 12,
		};
		const restored = parseDirectorDocument(JSON.parse(JSON.stringify(value)));
		expect(restored.settings.lighting).toEqual(value.settings.lighting);
	});

	it("migrates 早期平铺光照字段 without losing saved scenes", () => {
		const legacy = JSON.parse(JSON.stringify(doc()));
		legacy.settings = {
			aspect: 16 / 9,
			grid: true,
			sky: false,
			ambient: 1.5,
			sunlight: 3,
			azimuth: 90,
			elevation: 30,
			lightColor: "#aabbcc",
		};
		expect(parseDirectorDocument(legacy).settings.lighting).toEqual({
			globalEnabled: true,
			globalIntensity: 1.5,
			sunEnabled: true,
			sunColor: "#aabbcc",
			sunIntensity: 3,
			sunAzimuth: 90,
			sunElevation: 30,
		});
	});

	it("clamps 越界光照 instead of拒绝整份草稿", () => {
		const value = JSON.parse(JSON.stringify(doc()));
		value.settings.lighting = {
			globalEnabled: true,
			globalIntensity: 999,
			sunEnabled: true,
			sunColor: "rainbow",
			sunIntensity: -5,
			sunAzimuth: 1000,
			sunElevation: -400,
		};
		expect(parseDirectorDocument(value).settings.lighting).toEqual({
			globalEnabled: true,
			globalIntensity: 10,
			sunEnabled: true,
			sunColor: "#ffffff",
			sunIntensity: 0,
			sunAzimuth: 180,
			sunElevation: -90,
		});
	});
});
