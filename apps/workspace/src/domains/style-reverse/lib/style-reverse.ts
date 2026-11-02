/**
 * 风格反推的结果模型与解析。
 *
 * 这是一个**独立功能**：只负责「看图 → 画风」，不参与生成流程，
 * 也不依赖工作台的任何状态。解析保持宽松：模型偶尔会带代码围栏或
 * 前后解释，这里要能兜住，不能让一次反推白跑。
 */

export interface StyleReverseResult {
	/** 人类可读的画风名，例如「日系赛璐珞动画」。 */
	name: string;
	/** 可直接当优化提示词基线用的风格描述。 */
	stylePrompt: string;
	tags: string[];
	negative: string[];
	/** 0-1；低分表示风格混杂或看不清。 */
	confidence: number;
	adaptations?: { character: string; scene: string; prop: string };
}

/**
 * 模板未加载时的兜底指令。与服务端 `STYLE_REVERSE.md` 保持同一套约束，
 * 只是更短；正常情况都会用服务端可编辑版本。
 */
export const styleReverseFallbackInstruction = `你是画风标注器。输入是同一批作品的 1 到 N 张参考图，只回答「这批图是怎么画出来的」，不要描述画了什么。
禁止输出：人物姓名、发型、发饰、瞳色、服装款式、配饰、道具、场景地点、天气、剧情动作、画面文字。
提取角色、场景、道具都可共用的媒介、渲染、上色和整体视觉质感。stylePrompt 与 negative 不得包含无人、特定对象、场所、材质清单、景别、视角、构图或具体光源等单一对象约束。多图求交集，冲突项不写，降低 confidence。
只输出一个 JSON 对象，不要代码块和解释：
{"name":"4-12字中文风格名","stylePrompt":"跨类别共同风格描述","tags":["3-6个标签"],"negative":["共同风格应避免的相反特征"],"adaptations":{"character":"角色适配建议","scene":"场景适配建议","prop":"道具适配建议"},"confidence":0.0}
adaptations 分别说明三类对象如何使用共同风格；没有对应图时说明是推测建议，不虚构具体内容，不混入共同风格。
stylePrompt 用陈述句，主语是画面本身，不出现「这张图」「这些图」；negative 只放整组都不具备的特征。
无法判断的字段填 "unknown"；confidence 低于 0.4 时 name 写「无法确定」。`;

const stripCodeFence = (value: string) =>
	value
		.replace(/^\s*```(?:json)?\s*/i, "")
		.replace(/\s*```\s*$/i, "")
		.trim();

const pickObjectSlice = (value: string) => {
	const start = value.indexOf("{");
	const end = value.lastIndexOf("}");
	if (start < 0 || end <= start) return "";
	return value.slice(start, end + 1);
};

const readString = (value: unknown) => (typeof value === "string" ? value.trim() : "");

const readStringList = (value: unknown): string[] => {
	if (!Array.isArray(value)) return [];
	const seen = new Set<string>();
	const result: string[] = [];
	for (const item of value) {
		const text = readString(item);
		if (!text || seen.has(text)) continue;
		seen.add(text);
		result.push(text);
	}
	return result;
};

const readConfidence = (value: unknown) => {
	const numeric = typeof value === "number" ? value : Number.parseFloat(readString(value));
	if (!Number.isFinite(numeric)) return 0;
	return Math.min(1, Math.max(0, numeric));
};

/**
 * 解析一次反推输出。返回 null 表示整段不可用（调用方据此提示重试）。
 *
 * 模型没按 JSON 输出时不直接失败：把整段文本当作风格描述，
 * 名称留空由调用方兜底，至少让用户拿到可用的风格串。
 */
export const parseStyleReverseOutput = (raw: string): StyleReverseResult | null => {
	const text = stripCodeFence(raw ?? "");
	if (!text) return null;

	const slice = pickObjectSlice(text);
	if (slice) {
		try {
			const parsed = JSON.parse(slice) as Record<string, unknown>;
			const stylePrompt = readString(parsed.stylePrompt ?? parsed.style_prompt);
			const name = readString(parsed.name);
			if (stylePrompt || name) {
				const adaptations = parsed.adaptations;
				const guidance =
					adaptations && typeof adaptations === "object" && !Array.isArray(adaptations)
						? (adaptations as Record<string, unknown>)
						: undefined;
				return {
					name: name || "未命名风格",
					stylePrompt: stylePrompt || name,
					tags: readStringList(parsed.tags),
					negative: readStringList(parsed.negative),
					confidence: readConfidence(parsed.confidence),
					...(guidance
						? {
								adaptations: {
									character: readString(guidance.character),
									scene: readString(guidance.scene),
									prop: readString(guidance.prop),
								},
							}
						: {}),
				};
			}
		} catch {
			// 落到下面的纯文本兜底。
		}
	}

	const firstLine =
		text
			.split("\n")
			.map((line) => line.trim())
			.find(Boolean) ?? "";
	return {
		name: firstLine.slice(0, 16) || "未命名风格",
		stylePrompt: text,
		tags: [],
		negative: [],
		confidence: 0,
	};
};

/** 把结果拼成一段可直接填进「优化提示词」的文本。 */
export const styleReverseToPromptText = (result: StyleReverseResult) => {
	const parts = [result.stylePrompt.trim()];
	if (result.negative.length > 0) {
		parts.push(`避免：${result.negative.join("、")}。`);
	}
	return parts.filter(Boolean).join("\n");
};
