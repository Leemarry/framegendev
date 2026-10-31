import { extractJsonPayload } from "./model-json";

export interface CaptionTranslationCue {
	id: string;
	text: string;
}

export interface CaptionTranslationPromptInput {
	sourceLanguage: string;
	targetLanguage: string;
	cues: CaptionTranslationCue[];
}

export interface CaptionTranslationPrompt {
	systemInstruction: string;
	prompt: string;
}

export const captionTranslationMaxCues = 120;
const maxCaptionTranslationPromptBytes = 20 * 1024;

/** 内置默认值；用户在「系统助手提示词」里保存版本后由调用方传入覆盖值。 */
export const captionTranslationSystemInstruction = [
	"你是专业影视字幕翻译。",
	"把每条字幕准确翻译成目标语言，保留语气、专有名词、数字和换行。",
	"不要合并、拆分或删除字幕。",
	'只输出 JSON 数组，不要 Markdown 代码块，不要解释；每项格式为 {"id":"原 id","text":"译文"}。',
].join("");

export function buildCaptionTranslationPrompt(
	input: CaptionTranslationPromptInput,
	systemInstruction: string = captionTranslationSystemInstruction,
): CaptionTranslationPrompt {
	const sourceLanguage = input.sourceLanguage.trim() || "自动识别";
	const targetLanguage = input.targetLanguage.trim();
	const cues = input.cues
		.map((cue) => ({ id: cue.id.trim(), text: cue.text.trim() }))
		.filter((cue) => cue.id && cue.text);
	if (cues.length === 0) throw new Error("当前字幕轨没有可翻译的字幕");
	if (cues.length > captionTranslationMaxCues) {
		throw new Error(`一次最多翻译 ${captionTranslationMaxCues} 条字幕，请分批处理`);
	}
	if (!targetLanguage) throw new Error("请选择目标语言");
	const prompt = [
		`源语言：${sourceLanguage}`,
		`目标语言：${targetLanguage}`,
		`字幕条数：${cues.length}`,
		"字幕 JSON：",
		JSON.stringify(cues),
	].join("\n");
	if (new TextEncoder().encode(prompt).length > maxCaptionTranslationPromptBytes) {
		throw new Error("字幕总长度过长，请拆成更短的字幕轨后重试");
	}
	return { systemInstruction, prompt };
}

export function parseCaptionTranslationResponse(
	raw: string,
	expectedIds: string[],
): Map<string, string> {
	if (expectedIds.length === 0) throw new Error("没有待翻译的字幕");
	if (new Set(expectedIds).size !== expectedIds.length) {
		throw new Error("字幕 id 重复，无法应用翻译");
	}
	const parsed = JSON.parse(extractJsonPayload(raw)) as unknown;
	const entries = Array.isArray(parsed)
		? parsed
		: parsed &&
			  typeof parsed === "object" &&
			  Array.isArray((parsed as { translations?: unknown }).translations)
			? (parsed as { translations: unknown[] }).translations
			: null;
	if (!entries) throw new Error("模型没有返回字幕翻译数组");
	const expected = new Set(expectedIds);
	const translated = new Map<string, string>();
	for (const entry of entries) {
		if (!entry || typeof entry !== "object") throw new Error("翻译结果格式不正确");
		const id = String((entry as { id?: unknown }).id ?? "").trim();
		const text = String((entry as { text?: unknown }).text ?? "").trim();
		if (!id || !expected.has(id)) throw new Error("模型返回了未知的字幕 id");
		if (!text) throw new Error(`字幕 ${id} 的译文为空`);
		if (translated.has(id)) throw new Error(`字幕 ${id} 的译文重复`);
		translated.set(id, text);
	}
	for (const id of expectedIds) {
		if (!translated.has(id)) throw new Error(`缺少字幕 ${id} 的译文`);
	}
	return translated;
}
