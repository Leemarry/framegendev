import type { PromptSource } from "./types";

/**
 * 与参考项目（infinite-canvas / infinite-canvas-unified）一致的统一 JSON 源。
 * 所有内置源都读 yukkcat/image-prompts 预处理后的 dist/sources/<id>.json，
 * 前端不再各自解析 GitHub 仓库。
 */
const REGISTRY_BASE = "https://raw.githubusercontent.com/yukkcat/image-prompts/main/dist/sources";

const registry = (id: string, name: string, homepage: string): PromptSource => ({
	id,
	name,
	url: `${REGISTRY_BASE}/${id}.json`,
	homepage,
	enabled: true,
	builtin: true,
});

export const DEFAULT_PROMPT_SOURCES: PromptSource[] = [
	registry(
		"banana-prompt-quicker",
		"Banana Prompt Quicker",
		"https://glidea.github.io/banana-prompt-quicker/",
	),
	registry(
		"davidwu-gpt-image2-prompts",
		"DavidWu GPT Image 2",
		"https://github.com/davidwuw0811-boop/awesome-gpt-image2-prompts",
	),
	registry(
		"freestylefly-gpt-image-2",
		"Freestylefly GPT Image 2",
		"https://github.com/freestylefly/awesome-gpt-image-2",
	),
	registry("awesome-gpt-image", "Awesome GPT Image", "https://github.com/ZeroLu/awesome-gpt-image"),
	registry(
		"awesome-gpt4o-image-prompts",
		"Awesome GPT-4o",
		"https://github.com/ImgEdify/Awesome-GPT4o-Image-Prompts",
	),
	registry(
		"youmind-gpt-image-2",
		"YouMind GPT Image 2",
		"https://github.com/YouMind-OpenLab/awesome-gpt-image-2",
	),
	registry(
		"youmind-nano-banana-pro",
		"YouMind Nano Banana Pro",
		"https://github.com/YouMind-OpenLab/awesome-nano-banana-pro-prompts",
	),
];
