import { afterEach, describe, expect, it } from "vitest";
import type { GenerationRoute } from "@/domains/generation/api/generation";
import { rememberLastUsedModelRouteId } from "@/domains/generation/lib/last-used-model";
import {
	findConfiguredGenerationRoute,
	findUsableGenerationRoute,
	preferredRoute,
} from "./generationCatalog";

const route = (id: string, overrides: Partial<GenerationRoute> = {}): GenerationRoute => ({
	adapter: "test.image",
	async: false,
	configured: true,
	docUrl: "",
	familyId: "family-image",
	id,
	kind: "image",
	label: id,
	model: "image-model",
	params: [],
	provider: "test",
	status: "available",
	supportsReferenceUrls: false,
	versionId: "version-image",
	...overrides,
});

const oldCustomID = "custom-gy-7c87ffa995a0b924b397b0fc";
const currentCustomID = "custom-token6688image-7c87ffa995a0b924b397b0fc";

describe("generation route resolution", () => {
	it("resolves current and legacy route ids", () => {
		const current = route(currentCustomID);
		const legacy = route("route-new", { legacyModelId: "model-old" });

		expect(findConfiguredGenerationRoute([current], "image", currentCustomID)).toBe(current);
		expect(findConfiguredGenerationRoute([legacy], "image", "model-old")).toBe(legacy);
	});

	it("does not use a configured route when the exact route exists but is unavailable", () => {
		const disabled = route(currentCustomID, { configured: false });
		expect(findUsableGenerationRoute([disabled], "image", currentCustomID, currentCustomID)).toBe(
			undefined,
		);
	});

	it("maps an old custom-provider id to the selected route with the same stable suffix", () => {
		const current = route(currentCustomID);
		expect(findUsableGenerationRoute([current], "image", oldCustomID, currentCustomID)).toBe(
			current,
		);
	});

	it("does not guess between different custom connections without a preferred route", () => {
		const first = route("custom-first-7c87ffa995a0b924b397b0fc");
		const second = route("custom-second-7c87ffa995a0b924b397b0fc");
		expect(findUsableGenerationRoute([first, second], "image", oldCustomID)).toBe(undefined);
	});
});

describe("preferredRoute", () => {
	afterEach(() => {
		window.localStorage.clear();
	});

	it("uses the route the user picked last time", () => {
		const first = route("route-image-a");
		const second = route("route-image-b");
		rememberLastUsedModelRouteId("image", second.id);

		expect(preferredRoute([first, second])).toBe(second);
	});

	it("keeps prompt optimization memory separate from plain text routes", () => {
		const textRoute = route("route-text", { kind: "text", provider: "openai" });
		rememberLastUsedModelRouteId("prompt-optimize", "route-text-other");

		expect(preferredRoute([textRoute])).toBe(textRoute);
		expect(preferredRoute([textRoute], "prompt-optimize")).toBe(textRoute);
	});

	it("ignores a remembered route that is no longer configured", () => {
		const usable = route("route-image-a");
		const dropped = route("route-image-b", { configured: false });
		rememberLastUsedModelRouteId("image", dropped.id);

		expect(preferredRoute([dropped, usable])).toBe(usable);
	});

	it("does not let the Codex sentinel leak into generation routes", () => {
		const first = route("route-video-a", { kind: "video" });
		rememberLastUsedModelRouteId("video", "codex");

		expect(preferredRoute([first])).toBe(first);
	});
});
