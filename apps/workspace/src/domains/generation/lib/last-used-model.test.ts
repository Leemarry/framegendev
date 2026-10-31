import { afterEach, describe, expect, it } from "vitest";
import {
	defaultPromptPackId,
	lastUsedCodexModelId,
	readLastUsedModelRouteId,
	rememberLastUsedModelRouteId,
	rememberPromptPackId,
} from "./last-used-model";

const storageKey = "mediago.generation.last-used-models.v1";

const writeRaw = (value: string) => {
	window.localStorage.setItem(storageKey, value);
};

afterEach(() => {
	window.localStorage.clear();
});

describe("last used model memory", () => {
	it("keeps a separate route id per purpose", () => {
		rememberLastUsedModelRouteId("video", "route-video-b");
		rememberLastUsedModelRouteId("prompt-optimize", "route-text-b");

		expect(readLastUsedModelRouteId("video")).toBe("route-video-b");
		expect(readLastUsedModelRouteId("prompt-optimize")).toBe("route-text-b");
		expect(readLastUsedModelRouteId("image")).toBe("");
	});

	it("remembers the Codex sentinel for prompt optimization", () => {
		rememberLastUsedModelRouteId("prompt-optimize", lastUsedCodexModelId);
		expect(readLastUsedModelRouteId("prompt-optimize")).toBe("codex");
	});

	it("ignores blank or whitespace-only picks", () => {
		rememberLastUsedModelRouteId("image", "route-image-b");
		rememberLastUsedModelRouteId("image", "  ");

		expect(readLastUsedModelRouteId("image")).toBe("route-image-b");
	});

	it("drops unknown purposes and non-string values from storage", () => {
		writeRaw(JSON.stringify({ image: "route-image", stale: "route-x", video: 42 }));

		expect(readLastUsedModelRouteId("image")).toBe("route-image");
		expect(readLastUsedModelRouteId("video")).toBe("");
	});

	it("falls back to nothing for corrupt storage", () => {
		writeRaw("{not json");

		expect(readLastUsedModelRouteId("video")).toBe("");
	});
});

describe("prompt pack memory", () => {
	const items = [{ id: "pack-a" }, { id: "pack-b" }];

	it("uses the pack from last time only while it is still in the list", () => {
		rememberPromptPackId("pack-b");

		expect(defaultPromptPackId(items)).toBe("pack-b");
		expect(defaultPromptPackId([{ id: "pack-a" }])).toBe("");
	});

	it("returns empty before the user has ever picked a pack", () => {
		expect(defaultPromptPackId(items)).toBe("");
	});
});
