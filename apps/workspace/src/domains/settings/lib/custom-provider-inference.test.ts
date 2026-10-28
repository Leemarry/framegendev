import { describe, expect, it } from "vitest";
import { emptyCustomModel, type CustomModel } from "../api/custom-providers";
import {
	matchesModelModalityFilter,
	mergeDiscoveredModels,
	modelParameterOptions,
} from "./custom-provider-inference";

const saved: CustomModel = {
	...emptyCustomModel("openai-video"),
	id: "video-v1",
	name: "Saved",
	metadata: { vendor: "keep" },
	wire: { referenceField: "images" },
};

describe("server declared provider models", () => {
	it("retains saved legacy fields when normalized discovery assigns a protocol group", () => {
		const discovered = {
			...saved,
			name: "Discovered",
			protocolGroup: "media",
			metadata: { newer: true },
		};
		expect(mergeDiscoveredModels([saved], [discovered])).toMatchObject([
			{ ...saved, metadata: { vendor: "keep", newer: true } },
		]);
	});
	it("fills newly declared reference capability without losing saved route and wire", () => {
		const existing: CustomModel = {
			...saved,
			protocolGroup: "video",
			routeId: "saved-route",
			capabilities: { input: [], output: ["video"], params: {} },
		};
		const discovered: CustomModel = {
			...existing,
			name: "New upstream label",
			metadata: { discoveryDetail: { id: "video-v1" } },
			capabilities: {
				input: ["image"],
				output: ["video"],
				params: { maxReferenceImages: 9 },
			},
			videoModes: ["text", "singleImage", "mixed"],
			requestOverride: { submitPath: "/videos/generations", imagesField: "images" },
			resultOverride: { pollPath: "/tasks/{id}" },
		};
		const [updated] = mergeDiscoveredModels([existing], [discovered]);
		expect(updated).toMatchObject({
			name: "Saved",
			routeId: "saved-route",
			wire: { referenceField: "images" },
			capabilities: { input: ["image"], params: { maxReferenceImages: 9 } },
			videoModes: ["text", "singleImage", "mixed"],
			requestOverride: { submitPath: "/videos/generations" },
			resultOverride: { pollPath: "/tasks/{id}" },
			metadata: { vendor: "keep", discoveryDetail: { id: "video-v1" } },
		});
	});
	it("replaces default capabilities created by legacy migration on refresh", () => {
		const existing: CustomModel = {
			...emptyCustomModel("openai-images"),
			id: "gpt-image-2.5-flare",
			name: "Saved image",
			editing: false,
			maxReferenceImages: 0,
			capabilities: {
				input: ["text"],
				operations: ["generate"],
				output: ["image"],
				params: { maxReferenceImages: 0 },
			},
		};
		const discovered: CustomModel = {
			...existing,
			name: "gpt-image-2.5-flare",
			editing: true,
			maxReferenceImages: 16,
			capabilities: { output: ["image"], params: { maxReferenceImages: 16 } },
		};
		const [updated] = mergeDiscoveredModels([existing], [discovered], {
			legacyCapabilities: true,
		});
		expect(updated).toMatchObject({
			editing: true,
			maxReferenceImages: 16,
			capabilities: { output: ["image"], params: { maxReferenceImages: 16 } },
		});
		expect(updated.capabilities?.input).toBeUndefined();
		expect(updated.capabilities?.operations).toBeUndefined();
	});
	it("retains unknown and audio models without guessing from their IDs", () => {
		const unknown: CustomModel = {
			...emptyCustomModel(),
			id: "seedance-video",
			name: "Unknown",
			kind: "unknown",
			capabilities: { unknown: true },
		};
		const audio = { ...emptyCustomModel("openai-audio"), id: "whisper-audio", name: "Audio" };
		expect(mergeDiscoveredModels([], [unknown, audio])).toEqual([unknown, audio]);
	});
	it("keeps saved models absent from a refreshed catalogue", () => {
		const added = { ...emptyCustomModel(), id: "new", name: "New" };
		expect(mergeDiscoveredModels([saved], [added])).toEqual([saved, added]);
	});
	it("uses declared v2 parameter values and treats explicit empty lists as unknown", () => {
		expect(
			modelParameterOptions({
				...saved,
				durations: ["99"],
				ratios: ["16:9"],
				capabilities: { params: { durations: ["5", "10"], ratios: [] } },
			}),
		).toEqual([{ key: "duration", label: "时长（秒）", values: ["5", "10"] }]);
	});
	it("reads original v1 parameters without adding guessed options", () => {
		expect(modelParameterOptions({ ...saved, resolutions: ["768p"] })).toEqual([
			{ key: "resolution", label: "分辨率", values: ["768p"] },
		]);
		expect(modelParameterOptions(saved)).toEqual([]);
	});
});

describe("model modality filters", () => {
	it("matches declared input or output modalities", () => {
		const model: CustomModel = {
			...emptyCustomModel(),
			kind: "text",
			capabilities: { input: ["text", "image"], output: ["text"] },
		};
		expect(matchesModelModalityFilter(model, "all")).toBe(true);
		expect(matchesModelModalityFilter(model, "text")).toBe(true);
		expect(matchesModelModalityFilter(model, "image")).toBe(true);
		expect(matchesModelModalityFilter(model, "video")).toBe(false);
		expect(matchesModelModalityFilter(model, "other")).toBe(false);
	});
	it("finds output-only media models and keeps audio or unconfirmed models under other", () => {
		const video: CustomModel = {
			...emptyCustomModel("openai-video"),
			capabilities: { input: [], output: ["video"] },
		};
		expect(matchesModelModalityFilter(video, "video")).toBe(true);
		expect(matchesModelModalityFilter(video, "text")).toBe(false);

		const audio = { ...emptyCustomModel("openai-audio"), id: "audio" };
		expect(matchesModelModalityFilter(audio, "other")).toBe(true);

		const unknown: CustomModel = {
			...emptyCustomModel(),
			id: "unknown",
			kind: "unknown",
			capabilities: { unknown: true },
		};
		expect(matchesModelModalityFilter(unknown, "other")).toBe(true);
	});
	it("falls back to kind for legacy models without capability declarations", () => {
		const image = { ...emptyCustomModel("openai-images"), id: "image" };
		expect(matchesModelModalityFilter(image, "image")).toBe(true);
		expect(matchesModelModalityFilter(image, "other")).toBe(false);
	});
	it("recognizes common modality aliases such as vision", () => {
		const model: CustomModel = {
			...emptyCustomModel(),
			capabilities: { input: ["text", "vision"], output: ["text"] },
		};
		expect(matchesModelModalityFilter(model, "image")).toBe(true);
	});
});
