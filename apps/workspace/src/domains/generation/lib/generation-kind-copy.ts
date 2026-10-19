import type { GenerationKind } from "../api/generation";

/**
 * 生成种类（image / video / audio / text）的全部用户可见词汇——唯一事实源。
 *
 * 为什么存在这个文件
 * ------------------
 * 同一份「图片/视频/音频」的叫法此前在四处各写了一遍条件三元：
 * `generationFormatters.ts`、`MediaGenerationHistory.tsx`、
 * `useGenerationTaskActions.ts`、`MediaGenerationWorkspace.tsx`（模块内私有常量），
 * 加上 `GenerationWorkspace.tsx` 里手写的提交按钮文案，一共五份。
 * 结果是同一个按钮在不同界面叫「生成图像」和「生成图片」。
 * 新界面需要这些词时，从这里取，不要重新写三元表达式。
 *
 * 为什么 `kindLabel` 和 `assetLabel` 是两个字段（不是笔误）
 * ------------------------------------------------------
 * - `kindLabel` 描述**生成种类这个概念**，用在「{kindLabel}生成供应商」这类句子里，
 *   中文习惯说「图像」。
 * - `assetLabel` 描述**具体的一个素材实体**，用在列表、徽标、文件名里，
 *   中文习惯说「图片」。
 * 二者并存是有意的；除此之外不允许再出现第三种写法（例如「生成音频」和「生成语音」
 * 这种同一按钮两种叫法的情况）。
 *
 * 新增生成种类时
 * --------------
 * `GenerationKind` 联合类型加一个成员后，TypeScript 会强制你在这里补一行，
 * 不需要再去找散落的 if。
 *
 * 不在本表里的文案
 * ----------------
 * 提示词占位符（`promptPlaceholder`）没有收进来：紧凑面板和完整面板的描述详略不同，
 * 属于各自界面的排版需要，由调用方通过 prop 传入。
 */

/** 一个生成种类在界面上会出现的全部固定词汇。 */
export interface GenerationKindCopy {
	/** 生成种类本身的名字，用于「{kindLabel}生成供应商」这类句式。 */
	kindLabel: string;
	/** 具体素材实体的名字，用于列表、徽标、文件名、删除提示。 */
	assetLabel: string;
	/** 提交按钮文案。 */
	submitLabel: string;
	/** 参考素材的按钮与图标按钮文案。 */
	referenceLabel: string;
	/** 参考素材选择对话框的标题。 */
	referenceDialogTitle: string;
	/** 参考素材数量单位，接在数字后面，如「2 张参考图」。 */
	referenceLimitUnit: string;
	/** 尺寸参数控件在画布/对话框里的标签。 */
	sizeLabel: string;
	/** 结果区域为空时的提示语。 */
	emptyResultText: string;
}

/**
 * 生成种类词汇表。
 *
 * 改这里的文案会同时影响生成页、对话框、文档分镜、画布和历史列表，
 * 这是有意的收敛，不是耦合失控。
 */
export const generationKindCopy: Record<GenerationKind, GenerationKindCopy> = {
	image: {
		kindLabel: "图像",
		assetLabel: "图片",
		submitLabel: "生成图片",
		referenceLabel: "参考图",
		referenceDialogTitle: "选择参考图",
		referenceLimitUnit: "张参考图",
		sizeLabel: "图片大小",
		emptyResultText: "生成后会在这里显示图片素材。",
	},
	video: {
		kindLabel: "视频",
		assetLabel: "视频",
		submitLabel: "生成视频",
		referenceLabel: "参考素材",
		referenceDialogTitle: "选择参考素材",
		referenceLimitUnit: "个参考素材",
		sizeLabel: "视频大小",
		emptyResultText: "生成后会在这里显示可预览的视频素材。",
	},
	audio: {
		kindLabel: "音频",
		assetLabel: "音频",
		submitLabel: "生成语音",
		referenceLabel: "参考素材",
		referenceDialogTitle: "选择参考素材",
		referenceLimitUnit: "个参考素材",
		sizeLabel: "音频大小",
		emptyResultText: "生成后会在这里显示可试听的音频素材。",
	},
	text: {
		kindLabel: "文本",
		assetLabel: "文本",
		submitLabel: "生成文本",
		referenceLabel: "参考素材",
		referenceDialogTitle: "选择参考素材",
		referenceLimitUnit: "个参考素材",
		sizeLabel: "文本大小",
		emptyResultText: "生成后会在这里显示文本结果。",
	},
};

/** 取某生成种类的词汇；未知种类回退到图片，保证旧数据不发生崩溃。 */
export const generationKindCopyOf = (kind: GenerationKind): GenerationKindCopy =>
	generationKindCopy[kind] ?? generationKindCopy.image;
