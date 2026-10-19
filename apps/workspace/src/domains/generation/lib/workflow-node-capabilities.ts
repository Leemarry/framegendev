import type { NodeDataType, NodeHandle } from "./workflow-schema-v4";

/**
 * 画布节点的唯一事实源。
 *
 * 所有节点——文本、图片、视频、音频、图片/视频/音频生成、3D 导演台，以及以后
 * 新增的特殊节点——都由同一个 `WorkflowNodeView` 渲染。某个节点显示什么、能做什么，
 * 只由这里的声明决定，视图里不允许出现 `node.type === "…"` 之类的判断。
 *
 * 新增特殊节点 = 在 `nodeCapabilities` 加一行；需要新动作时再补一条 `nodeTools`。
 */

/** 节点能产出或消费的媒体种类。 */
export type NodeOutputKind = "text" | "image" | "video" | "audio";

/** 节点在画布左侧工具栏里的分组。 */
export type NodeCategory = "generation" | "material" | "special";

export const nodeOutputKindOfDataType = (
	dataType: NodeDataType | undefined,
): NodeOutputKind | undefined => {
	switch (dataType) {
		case "IMAGE":
			return "image";
		case "VIDEO":
			return "video";
		case "AUDIO":
			return "audio";
		case "TEXT":
		case "STRING":
			return "text";
		default:
			return undefined;
	}
};

/** 图标标识；具体图标组件在视图层映射，避免 lib 依赖 UI 包。 */
export type NodeIconName = "text" | "image" | "video" | "audio" | "director" | "default";

/** 节点工具栏上的一个动作。实现一次，可被多个节点按 id 共用。 */
export interface NodeToolDefinition {
	id: string;
	label: string;
	/** 工具栏分组：来源处理排前面，编辑类排后面。 */
	group: "source" | "edit";
	/** 该工具适用的输出种类；空数组表示不按输出种类限制。 */
	appliesTo: readonly NodeOutputKind[];
}

/**
 * 工具注册表。`WorkflowNodeView` 按 id 分发到具体面板或动作，
 * 一个工具只实现一次，多个节点共享。
 */
export const nodeTools = {
	editText: { id: "editText", label: "编辑文本", group: "source", appliesTo: ["text"] },
	panorama: { id: "panorama", label: "全景取景", group: "source", appliesTo: ["image"] },
	imageTools: { id: "imageTools", label: "图片工具", group: "edit", appliesTo: ["image"] },
	trim: { id: "trim", label: "截取片段", group: "source", appliesTo: ["video"] },
	extractAudio: { id: "extractAudio", label: "提取音轨", group: "source", appliesTo: ["video"] },
	separate: { id: "separate", label: "分离音视频", group: "source", appliesTo: ["video"] },
	captureFirst: { id: "captureFirst", label: "截取首帧", group: "edit", appliesTo: ["video"] },
	captureLast: { id: "captureLast", label: "截取尾帧", group: "edit", appliesTo: ["video"] },
	captureCurrent: {
		id: "captureCurrent",
		label: "截取当前帧",
		group: "edit",
		appliesTo: ["video"],
	},
	speed: { id: "speed", label: "保持音高变速", group: "source", appliesTo: ["audio"] },
	audioEditor: { id: "audioEditor", label: "剪辑音频", group: "source", appliesTo: ["audio"] },
	openDirector: { id: "openDirector", label: "打开导演台", group: "source", appliesTo: [] },
} as const satisfies Record<string, NodeToolDefinition>;

export type NodeToolId = keyof typeof nodeTools;

/** 所有节点都会继承的通用动作；节点可以逐项覆盖。 */
export interface CommonNodeActions {
	saveToLibrary: boolean;
	replace: boolean;
	copy: boolean;
	duplicate: boolean;
	download: boolean;
	preview: boolean;
	rename: boolean;
}

const defaultCommonActions: CommonNodeActions = {
	saveToLibrary: true,
	replace: false,
	copy: true,
	duplicate: true,
	download: true,
	preview: true,
	rename: true,
};

/** 一个节点类型的完整声明。 */
export interface NodeCapability {
	type: string;
	/** 画布左侧工具栏里的名字。 */
	label: string;
	/** 生成按钮文案用的名词，如「视频」「图片」。 */
	noun: string;
	icon: NodeIconName;
	category: NodeCategory;
	/** 节点的默认输入/输出端口；旧数据缺端口时按此补齐。 */
	handles: readonly NodeHandle[];
	/** 喂给模型目录的媒体种类；生成类节点才有。 */
	settingsKind?: NodeOutputKind;
	/** 属性面板中由专属面板接管、通用参数列表要跳过的参数名。 */
	panelOwnedParams?: readonly string[];
	/** 该节点可用的工具，按显示顺序；会再按输出种类过滤。 */
	tools: readonly NodeToolId[];
	/**
	 * 这些类型的引用在该节点上最多只能连一条。
	 * 用于「音频生成只能引用一份图片或音频」这类按节点不同的连线约束。
	 */
	singleReferenceOf?: readonly NodeDataType[];
	/** 放大预览时是否显示取帧器。 */
	framePicker?: boolean;
	/** 选中时是否展开提示词/参数面板。 */
	expandedPanel?: boolean;
	/** 是否使用生成类的宽版尺寸。 */
	wide?: boolean;
	/** 纯文本节点：内容以文本渲染且可直接编辑。 */
	textual?: boolean;
	/** 允许直接落素材（上传/替换）。 */
	dropMedia?: boolean;
	/** 旧版遗留节点：仍能读取历史数据，但不再出现在创建工具栏。 */
	legacy?: boolean;
	common?: Partial<CommonNodeActions>;
}

/**
 * 节点能力表。每一行就是一个节点类型；视图不再写类型分支。
 */
export const nodeCapabilities: Record<string, NodeCapability> = {
	textNode: {
		type: "textNode",
		label: "文本",
		noun: "文本",
		icon: "text",
		category: "material",
		handles: [
			{
				id: "in",
				type: "target",
				dataType: ["TEXT", "STRING", "IMAGE", "VIDEO"],
				label: "文本、图片、视频输入",
				multiple: true,
			},
			{ id: "output", type: "source", dataType: "TEXT", label: "文本" },
		],
		textual: true,
		settingsKind: "text",
		expandedPanel: true,
		tools: ["editText"],
	},
	imageNode: {
		type: "imageNode",
		label: "图片素材",
		noun: "图片",
		icon: "image",
		category: "material",
		handles: [
			{ id: "in", type: "target", dataType: "IMAGE", label: "来源图片" },
			{ id: "output", type: "source", dataType: "IMAGE", label: "图像" },
		],
		dropMedia: true,
		tools: ["panorama", "imageTools"],
		common: { replace: true },
	},
	videoNode: {
		type: "videoNode",
		label: "视频素材",
		noun: "视频",
		icon: "video",
		category: "material",
		handles: [
			{ id: "in", type: "target", dataType: "VIDEO", label: "来源视频" },
			{ id: "output", type: "source", dataType: "VIDEO", label: "视频" },
		],
		dropMedia: true,
		framePicker: true,
		tools: ["trim", "extractAudio", "separate", "captureFirst", "captureLast", "captureCurrent"],
		common: { replace: true },
	},
	audioNode: {
		type: "audioNode",
		label: "音频素材",
		noun: "音频",
		icon: "audio",
		category: "material",
		handles: [
			{ id: "in", type: "target", dataType: "AUDIO", label: "来源音频" },
			{ id: "output", type: "source", dataType: "AUDIO", label: "音频" },
		],
		dropMedia: true,
		tools: ["speed", "audioEditor"],
		common: { replace: true },
	},
	imageGeneration: {
		type: "imageGeneration",
		label: "图片生成",
		noun: "图片",
		icon: "image",
		category: "generation",
		handles: [
			{
				id: "in",
				type: "target",
				dataType: ["IMAGE", "TEXT"],
				label: "图片、文本输入",
				multiple: true,
			},
			{ id: "image", type: "source", dataType: "IMAGE", label: "生成图像" },
		],
		settingsKind: "image",
		expandedPanel: true,
		wide: true,
		tools: ["panorama", "imageTools"],
	},
	videoGeneration: {
		type: "videoGeneration",
		label: "视频生成",
		noun: "视频",
		icon: "video",
		category: "generation",
		handles: [
			{
				id: "in",
				type: "target",
				dataType: ["IMAGE", "VIDEO", "AUDIO", "TEXT"],
				label: "图片、视频、音频、文本输入",
				multiple: true,
			},
			{ id: "output", type: "source", dataType: "VIDEO", label: "生成视频" },
		],
		settingsKind: "video",
		panelOwnedParams: [
			"aspectRatio",
			"ratio",
			"resolution",
			"duration",
			"generateAudio",
			"videoMode",
		],
		expandedPanel: true,
		wide: true,
		framePicker: true,
		tools: ["trim", "extractAudio", "separate", "captureFirst", "captureLast", "captureCurrent"],
	},
	audioGeneration: {
		type: "audioGeneration",
		label: "音频生成",
		noun: "音频",
		icon: "audio",
		category: "generation",
		handles: [
			{
				id: "in",
				type: "target",
				dataType: ["IMAGE", "AUDIO", "TEXT"],
				label: "图片或音频限1个，文本不限",
				multiple: true,
			},
			{ id: "audio", type: "source", dataType: "AUDIO", label: "生成音频" },
		],
		settingsKind: "audio",
		singleReferenceOf: ["IMAGE", "AUDIO"],
		expandedPanel: true,
		wide: true,
		tools: ["speed", "audioEditor"],
	},
	director3D: {
		type: "director3D",
		label: "3D 导演台",
		noun: "3D 场景",
		icon: "director",
		category: "special",
		handles: [
			{
				id: "in",
				type: "target",
				dataType: ["TEXT", "STRING", "IMAGE", "VIDEO"],
				label: "文本、图片、视频参考",
				multiple: true,
			},
		],
		expandedPanel: true,
		tools: ["openDirector"],
	},

	// 旧版编辑类节点：保留端口定义以读取历史数据，画布左侧工具栏不再创建它们。
	imageInpaint: {
		type: "imageInpaint",
		label: "局部重绘",
		noun: "图片",
		icon: "image",
		category: "special",
		legacy: true,
		handles: [
			{ id: "image-input", type: "target", dataType: "IMAGE", label: "原图" },
			{ id: "mask-input", type: "target", dataType: "MASK", label: "蒙版" },
			{ id: "text-input", type: "target", dataType: "TEXT", label: "提示词" },
			{ id: "output", type: "source", dataType: "IMAGE", label: "重绘结果" },
		],
		tools: [],
	},
	videoTrim: {
		type: "videoTrim",
		label: "裁剪",
		noun: "视频",
		icon: "video",
		category: "special",
		legacy: true,
		handles: [
			{ id: "video-input", type: "target", dataType: "VIDEO", label: "原视频" },
			{ id: "output", type: "source", dataType: "VIDEO", label: "裁剪结果" },
		],
		tools: [],
	},
	videoExtractFrame: {
		type: "videoExtractFrame",
		label: "截帧",
		noun: "图片",
		icon: "image",
		category: "special",
		legacy: true,
		handles: [
			{ id: "video-input", type: "target", dataType: "VIDEO", label: "视频" },
			{ id: "output", type: "source", dataType: "IMAGE", label: "截图" },
		],
		tools: [],
	},
	videoExtractAudio: {
		type: "videoExtractAudio",
		label: "提取音频",
		noun: "音频",
		icon: "audio",
		category: "special",
		legacy: true,
		handles: [
			{ id: "video-input", type: "target", dataType: "VIDEO", label: "视频" },
			{ id: "output", type: "source", dataType: "AUDIO", label: "音频" },
		],
		tools: [],
	},
};

/** 画布左侧工具栏的分组顺序与标题。 */
export const nodeCategoryOrder: readonly { category: NodeCategory; title: string }[] = [
	{ category: "generation", title: "生成" },
	{ category: "material", title: "素材" },
	{ category: "special", title: "特殊" },
];

/** 按工具栏分组列出可创建的节点类型；遗留节点不出现在工具栏。 */
export function listNodeCapabilities(category: NodeCategory): NodeCapability[] {
	return Object.values(nodeCapabilities).filter(
		(item) => item.category === category && !item.legacy,
	);
}

/**
 * 用户可以在画布上新建的节点类型清单。
 *
 * 画布菜单、拖线选节点都用它，不再手抄一份类型字符串数组。
 */
export const creatableNodeTypes: readonly string[] = Object.values(nodeCapabilities)
	.filter((item) => !item.legacy)
	.map((item) => item.type);

/** 未知类型（旧数据或尚未注册的插件）的兜底声明，保证画布不崩。 */
const fallbackCapability: NodeCapability = {
	type: "unknown",
	label: "节点",
	noun: "内容",
	icon: "default",
	category: "special",
	handles: [],
	tools: [],
};

/** 取节点声明；未知类型返回通用兜底，调用方不必各自判空。 */
export function getNodeCapability(type: string): NodeCapability {
	return nodeCapabilities[type] ?? fallbackCapability;
}

/**
 * 从节点的端口推出它能承载的素材种类，供素材选择器决定只列哪一类素材。
 * 优先看输出端口，没有输出端口再看输入端口。
 */
export function nodeMediaKindOf(type: string): "image" | "video" | "audio" {
	const handles = getNodeCapability(type).handles;
	const reference =
		handles.find((handle) => handle.type === "source") ??
		handles.find((handle) => handle.type === "target");
	const dataType = Array.isArray(reference?.dataType) ? reference.dataType[0] : reference?.dataType;
	const kind = nodeOutputKindOfDataType(dataType);
	return kind === "video" || kind === "audio" ? kind : "image";
}

/** 解析后的节点能力：通用动作 + 按输出种类过滤后的工具。 */
export interface ResolvedNodeCapability {
	capability: NodeCapability;
	common: CommonNodeActions;
	kind?: NodeOutputKind;
	/** 已按输出种类过滤、并按分组排好序的工具 id。 */
	tools: NodeToolId[];
}

/**
 * 解析一个节点当前的能力集合。
 *
 * - 工具按 `appliesTo` 过滤：没有输出时媒体类工具不出现；
 *   不限输出种类的工具（如打开导演台）始终可用。
 * - `common` 由默认值与节点覆盖合并而来。
 */
export function resolveNodeCapabilities({
	type,
	outputKind,
}: {
	type: string;
	outputKind?: NodeOutputKind;
}): ResolvedNodeCapability {
	const capability = getNodeCapability(type);
	const order = { source: 0, edit: 1 } as const;
	const tools = capability.tools
		.filter((id) => {
			const tool: NodeToolDefinition | undefined = nodeTools[id];
			if (!tool) return false;
			if (!tool.appliesTo.length) return true;
			return outputKind ? tool.appliesTo.includes(outputKind) : false;
		})
		.sort((left, right) => order[nodeTools[left].group] - order[nodeTools[right].group]);
	return {
		capability,
		common: { ...defaultCommonActions, ...capability.common },
		kind: outputKind,
		tools: [...tools],
	};
}
