import type { TimelineCaptionStyle } from "./sample";

export interface CaptionStylePreset {
	id: string;
	label: string;
	hint: string;
	style: TimelineCaptionStyle;
}

export const captionStylePresets: CaptionStylePreset[] = [
	{
		id: "clean-white",
		label: "清爽白字",
		hint: "底部白字 + 2px 黑描边",
		style: {
			fontSize: 42,
			color: "#ffffff",
			position: "bottom",
			fontFamily: "microsoft-yahei",
			strokeWidth: 2,
			strokeColor: "#000000",
			backgroundColor: "#000000",
			backgroundOpacity: 0,
		},
	},
	{
		id: "yellow-emphasis",
		label: "黄黑强调",
		hint: "黄色大字 + 6px 黑描边，适合重点句",
		style: {
			fontSize: 54,
			color: "#ffd400",
			position: "bottom",
			fontFamily: "microsoft-yahei",
			strokeWidth: 6,
			strokeColor: "#000000",
			backgroundColor: "#000000",
			backgroundOpacity: 0,
		},
	},
	{
		id: "black-box",
		label: "黑底白字",
		hint: "白色字幕 + 60% 黑色底板",
		style: {
			fontSize: 40,
			color: "#ffffff",
			position: "bottom",
			fontFamily: "microsoft-yahei",
			strokeWidth: 2,
			strokeColor: "#000000",
			backgroundColor: "#000000",
			backgroundOpacity: 60,
		},
	},
	{
		id: "top-note",
		label: "顶部注释",
		hint: "顶部小字 + 30% 黑色底板",
		style: {
			fontSize: 32,
			color: "#ffffff",
			position: "top",
			fontFamily: "microsoft-yahei",
			strokeWidth: 2,
			strokeColor: "#000000",
			backgroundColor: "#000000",
			backgroundOpacity: 30,
		},
	},
];
