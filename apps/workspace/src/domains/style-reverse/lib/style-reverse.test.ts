import { describe, expect, it } from "vitest";
import { parseStyleReverseOutput, styleReverseToPromptText } from "./style-reverse";

describe("parseStyleReverseOutput", () => {
	it("reads the strict JSON contract", () => {
		const result = parseStyleReverseOutput(
			'{"name":"日系赛璐珞动画","stylePrompt":"日式 2D 动画，赛璐珞平涂。","tags":["赛璐珞","平涂"],"negative":["厚涂"],"confidence":0.86}',
		);

		expect(result).toEqual({
			name: "日系赛璐珞动画",
			stylePrompt: "日式 2D 动画，赛璐珞平涂。",
			tags: ["赛璐珞", "平涂"],
			negative: ["厚涂"],
			confidence: 0.86,
		});
	});

	it("tolerates a fenced block with prose around it", () => {
		const result = parseStyleReverseOutput(
			'好的，结果如下：\n```json\n{"name":"胶片人像","stylePrompt":"35mm 胶片摄影。","tags":[],"negative":[],"confidence":1.4}\n```\n希望有帮助。',
		);

		expect(result?.name).toBe("胶片人像");
		// 置信度被夹到 0-1。
		expect(result?.confidence).toBe(1);
	});

	it("dedupes tags and drops empty entries", () => {
		const result = parseStyleReverseOutput(
			'{"name":"水墨","stylePrompt":"宣纸水墨。","tags":["水墨","水墨","","留白"],"negative":[],"confidence":0.5}',
		);

		expect(result?.tags).toEqual(["水墨", "留白"]);
	});

	it("keeps category guidance separate from the reusable prompt", () => {
		const result = parseStyleReverseOutput(
			'{"name":"写实","stylePrompt":"写实渲染，柔和层次。","negative":["卡通描线"],"adaptations":{"character":"角色保持自然材质","scene":"场景保持统一光影","prop":"道具纹理细腻"},"confidence":0.8}',
		);
		expect(result?.adaptations).toEqual({
			character: "角色保持自然材质",
			scene: "场景保持统一光影",
			prop: "道具纹理细腻",
		});
		expect(styleReverseToPromptText(result!)).toBe("写实渲染，柔和层次。\n避免：卡通描线。");
	});

	it("keeps plain text usable when the model skips JSON", () => {
		const result = parseStyleReverseOutput("  厚涂插画，暖色逆光，笔触明显。  ");

		expect(result?.stylePrompt).toBe("厚涂插画，暖色逆光，笔触明显。");
		expect(result?.confidence).toBe(0);
	});

	it("returns null for empty output", () => {
		expect(parseStyleReverseOutput("   ")).toBeNull();
	});
});

describe("styleReverseToPromptText", () => {
	it("appends the negative hints after the style description", () => {
		const text = styleReverseToPromptText({
			name: "胶片人像",
			stylePrompt: "35mm 胶片人像摄影，浅景深。",
			tags: [],
			negative: ["CG 渲染", "硬边阴影"],
			confidence: 0.8,
		});

		expect(text).toBe("35mm 胶片人像摄影，浅景深。\n避免：CG 渲染、硬边阴影。");
	});

	it("omits the negative line when there is nothing to avoid", () => {
		const text = styleReverseToPromptText({
			name: "水墨",
			stylePrompt: "宣纸水墨。",
			tags: [],
			negative: [],
			confidence: 0.5,
		});

		expect(text).toBe("宣纸水墨。");
	});
});
