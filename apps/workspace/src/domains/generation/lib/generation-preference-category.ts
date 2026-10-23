/** 生成设置按资源类型隔离的唯一事实源：角色/场景/道具/分镜各存一套模型、参数与预设。 */
export const generationPreferenceCategories = ["character", "scene", "prop", "storyboard"] as const;

export type GenerationPreferenceCategory = (typeof generationPreferenceCategories)[number];

/** 把文档或资源类别收窄为生成设置类别；不是资源类型时返回 undefined，走通用设置。 */
export function generationPreferenceCategory(
	value: unknown,
): GenerationPreferenceCategory | undefined {
	return generationPreferenceCategories.find((category) => category === value);
}
