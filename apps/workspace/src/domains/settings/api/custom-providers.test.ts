import { describe, expect, it } from "vitest";
import { emptyCustomModel, type CustomModel, type CustomModelWire } from "./custom-providers";

describe("custom provider wire contract", () => {
	it("keeps the full Core wire shape across a JSON round-trip", () => {
		const wire: CustomModelWire = {
			taskIDPaths: ["data.task_id"],
			durationAsString: true,
			sizeField: "size",
			referenceShape: "single",
			imagesField: "images",
			videosField: "videos",
			audiosField: "audios",
			firstFrameField: "first_frame",
			lastFrameField: "last_frame",
			promptReferenceTemplate: { image: "@图片{index}" },
			modeValues: { reference: "reference" },
			extra: { count: 1 },
			statusKeys: ["state"],
			statusValues: { working: "running" },
			resultPaths: ["data.url"],
			base64Paths: ["data.b64"],
			mimePaths: ["data.mime"],
		};
		const model: CustomModel = {
			...emptyCustomModel("openai-video"),
			id: "clip",
			name: "Clip",
			protocolOverride: "openai-video",
			requestOverride: wire,
			resultOverride: { resultPaths: ["data.url"] },
		};

		const roundTrip = JSON.parse(JSON.stringify(model)) as CustomModel;
		expect(roundTrip.protocolOverride).toBe("openai-video");
		expect(roundTrip.requestOverride?.taskIDPaths).toEqual(["data.task_id"]);
		expect(roundTrip.requestOverride?.durationAsString).toBe(true);
		expect(roundTrip.requestOverride?.imagesField).toBe("images");
		expect(roundTrip.requestOverride?.promptReferenceTemplate).toEqual({
			image: "@图片{index}",
		});
		expect(roundTrip.resultOverride?.resultPaths).toEqual(["data.url"]);
	});
});
