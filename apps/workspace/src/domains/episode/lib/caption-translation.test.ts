import { describe, expect, it } from "vitest";
import {
	buildCaptionTranslationPrompt,
	captionTranslationMaxCues,
	parseCaptionTranslationResponse,
} from "./caption-translation";

const cues = [
	{ id: "caption-1", text: "从 Markdown 开始。" },
	{ id: "caption-2", text: "让智能体提出修改建议。" },
];

describe("caption translation", () => {
	it("builds a strict JSON translation prompt", () => {
		const result = buildCaptionTranslationPrompt({
			sourceLanguage: "中文",
			targetLanguage: "英文",
			cues,
		});
		expect(result.systemInstruction).toContain("只输出 JSON 数组");
		expect(result.prompt).toContain("源语言：中文");
		expect(result.prompt).toContain("目标语言：英文");
		expect(result.prompt).toContain('"id":"caption-1"');
		expect(result.prompt).toContain('"text":"从 Markdown 开始。"');
	});
	it("parses plain, fenced and wrapped translation arrays", () => {
		const plain = parseCaptionTranslationResponse(
			'[{"id":"caption-1","text":"Start with Markdown."},{"id":"caption-2","text":"Let the agent suggest edits."}]',
			["caption-1", "caption-2"],
		);
		expect(plain.get("caption-1")).toBe("Start with Markdown.");
		expect(plain.get("caption-2")).toBe("Let the agent suggest edits.");

		const fenced = parseCaptionTranslationResponse(
			'```json\n[{"id":"caption-1","text":"A"},{"id":"caption-2","text":"B"}]\n```',
			["caption-1", "caption-2"],
		);
		expect(fenced.get("caption-1")).toBe("A");

		const wrapped = parseCaptionTranslationResponse(
			'{"translations":[{"id":"caption-1","text":"A"},{"id":"caption-2","text":"B"}]}',
			["caption-1", "caption-2"],
		);
		expect(wrapped.get("caption-2")).toBe("B");
	});
	it("rejects missing, unknown, duplicate and empty translations", () => {
		expect(() =>
			parseCaptionTranslationResponse('[{"id":"caption-1","text":"A"}]', [
				"caption-1",
				"caption-2",
			]),
		).toThrow("缺少字幕 caption-2");
		expect(() =>
			parseCaptionTranslationResponse(
				'[{"id":"caption-1","text":"A"},{"id":"unknown","text":"B"}]',
				["caption-1", "caption-2"],
			),
		).toThrow("未知的字幕 id");
		expect(() =>
			parseCaptionTranslationResponse(
				'[{"id":"caption-1","text":"A"},{"id":"caption-1","text":"B"}]',
				["caption-1"],
			),
		).toThrow("译文重复");
		expect(() =>
			parseCaptionTranslationResponse(
				'[{"id":"caption-1","text":" "},{"id":"caption-2","text":"B"}]',
				["caption-1", "caption-2"],
			),
		).toThrow("译文为空");
	});
	it("rejects empty or oversized requests", () => {
		expect(() =>
			buildCaptionTranslationPrompt({ sourceLanguage: "", targetLanguage: "英文", cues: [] }),
		).toThrow("没有可翻译的字幕");
		expect(() =>
			buildCaptionTranslationPrompt({
				sourceLanguage: "",
				targetLanguage: "",
				cues,
			}),
		).toThrow("请选择目标语言");
		expect(() =>
			buildCaptionTranslationPrompt({
				sourceLanguage: "",
				targetLanguage: "英文",
				cues: Array.from({ length: captionTranslationMaxCues + 1 }, (_, index) => ({
					id: `caption-${index}`,
					text: "字幕",
				})),
			}),
		).toThrow("一次最多翻译");
	});
});
