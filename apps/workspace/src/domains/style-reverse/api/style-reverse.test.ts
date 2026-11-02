import { expect, it, vi } from "vitest";
import { reverseStyleFromImage, saveReverseStylePreset } from "./style-reverse";

const mocks = vi.hoisted(() => ({
	post: vi.fn(),
	list: vi.fn(),
	createPack: vi.fn(),
	createPreset: vi.fn(),
}));
vi.mock("@/shared/lib/http", () => ({ default: { post: mocks.post } }));
vi.mock("@/domains/settings/api/packs", () => ({
	listPromptPacks: mocks.list,
	createPromptPack: mocks.createPack,
}));
vi.mock("@/domains/generation/api/prompt-presets", () => ({
	createPromptPreset: mocks.createPreset,
}));

it("sends the chosen executor, image and reverse assistant instruction", async () => {
	mocks.post.mockResolvedValue({ data: { text: "style" } });
	const result = await reverseStyleFromImage({
		imageUrls: ["data:image/png;base64,YWJj"],
		systemInstruction: "style assistant",
		executor: "codex",
	});
	expect(result).toBe("style");
	expect(mocks.post).toHaveBeenCalledWith(
		"/generation/text/complete",
		expect.objectContaining({
			executor: "codex",
			tryImageInput: true,
			systemInstruction: "style assistant",
			referenceUrls: ["data:image/png;base64,YWJj"],
		}),
		expect.any(Object),
	);
});

it("saves the style in an editable local pack", async () => {
	mocks.list.mockResolvedValue([]);
	mocks.createPack.mockResolvedValue({ id: "local.style-reverse", source: "local" });
	mocks.createPreset.mockResolvedValue({ name: "风格" });
	await saveReverseStylePreset({
		name: "风格",
		stylePrompt: "柔和描线",
		tags: [],
		negative: [],
		confidence: 0.8,
	});
	expect(mocks.createPack).toHaveBeenCalledWith({
		id: "local.style-reverse",
		name: "我的反推风格",
	});
	expect(mocks.createPreset).toHaveBeenCalledWith(
		expect.objectContaining({
			packId: "local.style-reverse",
			prompt: "柔和描线",
			category: "style",
		}),
	);
});
