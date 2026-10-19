import type { GenerationMessageResponse } from "../api/generation";
import type { WorkflowNode } from "./workflow-schema-v4";
import { uploadMediaAsset } from "@/domains/workspace/api/media";
import { apiResourceURL } from "@/shared/lib/api-base";

export type WorkflowImageTool = "inpaint" | "lighting" | "angle" | "panorama";
export type ImageToolConfig = {
	mode: WorkflowImageTool;
	settings: ImageToolSettings;
	original: string;
	guide?: string;
	mask?: string;
};

export function readImageToolConfig(value: unknown): ImageToolConfig | undefined {
	if (!value || typeof value !== "object") return;
	const v = value as Partial<ImageToolConfig>;
	if (
		!v.mode ||
		!["inpaint", "lighting", "angle", "panorama"].includes(v.mode) ||
		!v.settings ||
		typeof v.original !== "string"
	)
		return;
	if (v.mode === "inpaint" && (typeof v.guide !== "string" || typeof v.mask !== "string")) return;
	return v as ImageToolConfig;
}

/** Composite only successful inpaint results; pending jobs retain their real task ID for recovery. */
export async function finishWorkflowImageTool(
	node: WorkflowNode,
	result: GenerationMessageResponse,
	projectId: string,
): Promise<GenerationMessageResponse> {
	const tool = readImageToolConfig(node.data.config?.params?.imageTool);
	if (
		tool?.mode !== "inpaint" ||
		result.error ||
		!["completed", "succeeded", "success"].includes(result.status)
	)
		return result;
	const assets: GenerationMessageResponse["assets"] = [];
	for (const candidate of result.assets) {
		if (candidate.kind !== "image") continue;
		const url =
			candidate.url ||
			(candidate.base64 && candidate.mimeType
				? `data:${candidate.mimeType};base64,${candidate.base64}`
				: "");
		if (!url) continue;
		const blob = await compositeInpaint(
			apiResourceURL(tool.original),
			apiResourceURL(url),
			apiResourceURL(tool.mask!),
		);
		const asset = await uploadMediaAsset(
			new File([blob], `${node.data.label}.png`, { type: "image/png" }),
			projectId,
		);
		assets.push({
			...candidate,
			assetId: asset.id,
			url: asset.url,
			base64: undefined,
			mimeType: "image/png",
		});
	}
	if (!assets.length) throw new Error("重绘任务未返回可合成的图片");
	return { ...result, assets };
}
export const workflowImageToolLabels: Record<WorkflowImageTool, string> = {
	inpaint: "局部重绘",
	lighting: "打光",
	angle: "多角度",
	panorama: "全景",
};
export type ImageToolSettings = {
	azimuth: number;
	elevation: number;
	brightness: number;
	color: string;
	rim: boolean;
	rimAzimuth: number;
	rimElevation: number;
	rimBrightness: number;
	rimColor: string;
	distance: number;
	lens: number;
	panorama: "sphere" | "cylinder";
	description: string;
};
export const defaultImageToolSettings = (): ImageToolSettings => ({
	azimuth: 0,
	elevation: 25,
	brightness: 50,
	color: "#ffffff",
	rim: false,
	rimAzimuth: -180,
	rimElevation: 20,
	rimBrightness: 50,
	rimColor: "#ffffff",
	distance: 4.8,
	lens: 50,
	panorama: "sphere",
	description: "",
});
export const anglePresets = [
	["正面", 0, 0],
	["背面", -180, 0],
	["左前", -45, 0],
	["右前", 45, 0],
	["左侧", -90, 0],
	["右侧", 90, 0],
	["左后", -135, 0],
	["右后", 135, 0],
	["俯拍", 0, 60],
	["仰拍", 0, -60],
] as const;
export const lightingPresets = [
	{ name: "柔曝胶片", azimuth: 0, elevation: 25, brightness: 85, color: "#fff3dd", rim: false },
	{
		name: "冰蓝背光",
		azimuth: 0,
		elevation: 20,
		brightness: 25,
		color: "#ffffff",
		rim: true,
		rimColor: "#72a7ff",
	},
	{ name: "经典肖像", azimuth: -45, elevation: 35, brightness: 50, color: "#ffffff", rim: false },
	{
		name: "霓虹夜色",
		azimuth: 90,
		elevation: 10,
		brightness: 55,
		color: "#52e5ec",
		rim: true,
		rimAzimuth: -135,
		rimColor: "#ff67ca",
	},
	{
		name: "暮色暖调",
		azimuth: -120,
		elevation: 10,
		brightness: 65,
		color: "#ffad69",
		rim: true,
		rimAzimuth: 150,
		rimColor: "#ffc078",
	},
	{ name: "暗影悬疑", azimuth: -90, elevation: 30, brightness: 15, color: "#ffffff", rim: false },
	{ name: "金色柔光", azimuth: -45, elevation: 15, brightness: 65, color: "#ffd28a", rim: false },
	{ name: "冷灰银幕", azimuth: 45, elevation: 25, brightness: 40, color: "#b7c9db", rim: false },
];

export function imageToolPrompt(mode: WorkflowImageTool, settings: ImageToolSettings) {
	for (const key of [
		"azimuth",
		"elevation",
		"brightness",
		"rimAzimuth",
		"rimElevation",
		"rimBrightness",
		"distance",
		"lens",
	] as const)
		if (!Number.isFinite(settings[key])) throw new Error("图片工具参数无效");
	const preserve =
		"保留参考图中的人物身份、人数、服装、物体关系、材质和画风。输出单张成品图，不添加文字、网格、相机或灯具。";
	if (mode === "inpaint")
		return `第一张是原图，第二张是区域引导图。仅修改第二张图红色涂抹区域，红色不是成品内容；保留选区外全部像素，构图和尺寸不变。重绘要求：${settings.description}`;
	if (mode === "panorama")
		return `${preserve}从同一固定相机位置重建和延展环境，推断不可见区域，左右边缘无缝衔接，地平线居中。${settings.panorama === "sphere" ? "输出2:1等距柱状投影球形全景纹理，水平360度、垂直180度，包含天顶与地面。" : "输出4:1柱形全景纹理，水平360度，地平线保持水平。"}不要鱼眼、小行星视图或分格。${settings.description}`;
	const azimuth = (settings.azimuth * Math.PI) / 180,
		elevation = (settings.elevation * Math.PI) / 180;
	const position = [
		Math.cos(elevation) * Math.sin(azimuth),
		Math.sin(elevation),
		Math.cos(elevation) * Math.cos(azimuth),
	];
	const coordinate = "以参考图为坐标基准：X向画面右侧，Y向上，Z向原相机，主体中心为原点。";
	if (mode === "angle")
		return `${preserve}${coordinate}只移动相机，不转动人物或物体。相机方位角${settings.azimuth}度，仰角${settings.elevation}度，位置(${position.map((n) => (n * settings.distance).toFixed(3)).join(",")})，朝向主体中心；原相机距离4.8，新距离${settings.distance}，焦距${settings.lens}mm。${Math.abs(settings.azimuth) > 90 ? "显示背面被遮挡的表面，不把正面五官画到背面，不让人物回头迎合相机。" : "正确改变可见面、遮挡关系和背景透视。"}不要镜像或平面扭曲。${settings.description}`;
	return `${preserve}${coordinate}保持原构图、视角、人物动作和背景几何，仅改变光照。主光源位于方位${settings.azimuth}度、高度${settings.elevation}度，归一化位置(${position.map((n) => n.toFixed(3)).join(",")})；光从该位置射向主体，不是反方向。亮度${settings.brightness}%，颜色${settings.color}。${settings.rim ? `独立轮廓光：方位${settings.rimAzimuth}度，高度${settings.rimElevation}度，亮度${settings.rimBrightness}%，颜色${settings.rimColor}。` : "不额外添加轮廓光。"}${settings.description}`;
}

export function panoramaViews(
	mode: "sphere" | "cylinder",
	count: 1 | 4 | 12,
	yaw: number,
	pitch: number,
) {
	return Array.from({ length: count }, (_, i) => ({
		yaw:
			(((yaw +
				(count === 1
					? 0
					: ((i % (mode === "cylinder" && count === 12 ? 12 : 4)) * 360) /
						(mode === "cylinder" && count === 12 ? 12 : 4))) %
				360) +
				360) %
			360,
		pitch:
			mode === "cylinder"
				? 0
				: count === 1
					? Math.max(-85, Math.min(85, pitch))
					: count === 12
						? 45 - Math.floor(i / 4) * 45
						: 0,
	}));
}

export async function loadWorkflowImage(src: string): Promise<HTMLImageElement> {
	const image = new Image();
	image.crossOrigin = "anonymous";
	image.src = src;
	await image.decode();
	if (!image.naturalWidth || image.naturalWidth * image.naturalHeight > 32_000_000)
		throw new Error("图片尺寸无效或超过 3200 万像素");
	return image;
}
export function canvasPNG(canvas: HTMLCanvasElement): Promise<Blob> {
	return new Promise((resolve, reject) =>
		canvas.toBlob(
			(blob) => (blob ? resolve(blob) : reject(new Error("图片编码失败"))),
			"image/png",
		),
	);
}
export async function compositeInpaint(
	original: string,
	generated: string,
	mask: string,
): Promise<Blob> {
	const [source, result, selection] = await Promise.all([
		loadWorkflowImage(original),
		loadWorkflowImage(generated),
		loadWorkflowImage(mask),
	]);
	if (
		source.naturalWidth !== selection.naturalWidth ||
		source.naturalHeight !== selection.naturalHeight
	)
		throw new Error("原图和蒙版尺寸不一致");
	const canvas = document.createElement("canvas");
	canvas.width = source.naturalWidth;
	canvas.height = source.naturalHeight;
	const ctx = canvas.getContext("2d")!;
	ctx.drawImage(result, 0, 0, canvas.width, canvas.height);
	ctx.globalCompositeOperation = "destination-in";
	ctx.drawImage(selection, 0, 0);
	ctx.globalCompositeOperation = "destination-over";
	ctx.drawImage(source, 0, 0);
	return canvasPNG(canvas);
}
