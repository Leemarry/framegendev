import { AudioLines, FileText, Film, Image as ImageIcon, type LucideIcon } from "lucide-react";
import type { StudioTab } from "@/domains/workspace/components/ProjectNavigatorTypes";

export interface StudioKindMeta {
	description: string;
	icon: LucideIcon;
	kind: StudioTab;
	label: string;
}

/** The four generation kinds shown in the toolbox, creation dialog and history. */
export const studioKindMetas: StudioKindMeta[] = [
	{
		kind: "video",
		label: "视频生成",
		description: "从分镜、运镜到镜头语言，生成完整视频片段。",
		icon: Film,
	},
	{
		kind: "image",
		label: "图片生成",
		description: "角色、场景与道具参考图，多角度保持同一设定。",
		icon: ImageIcon,
	},
	{
		kind: "text",
		label: "文本生成",
		description: "剧本、角色小传、分镜描述与提示词整理。",
		icon: FileText,
	},
	{
		kind: "audio",
		label: "音频生成",
		description: "对白配音、环境音效与配乐素材。",
		icon: AudioLines,
	},
];

export const studioConversationGroups = studioKindMetas.map(({ icon, kind, label }) => ({
	icon,
	kind,
	label,
}));

export const defaultStudioConversationKind: StudioTab = "video";
