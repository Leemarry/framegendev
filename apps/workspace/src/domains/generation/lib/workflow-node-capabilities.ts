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

/** 节点产出或消费的媒体种类。 */
export type NodeOutputKind = "text" | "image" | "video" | "audio";

/** 画布左侧工具条的分组。 */
export type NodeCategory = "generation" | "material" | "special";

/** 输出数据类型 -> 种类；未知类型（如 MASK）不归入任何种类。 */
export const nodeOutputKindOfDataType = (dataType?: NodeDataType): NodeOutputKind | undefined => {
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

/**
 * 节点图标标识。与官方每个节点 `defineOptions({ icon })` 一一对应：
 * 素材节点与生成节点用不同图标，工具栏、「添加节点」菜单、节点壳共用这一份。
 */
export type NodeIconName =
	| "text"
	| "image"
	| "video"
	| "audio"
	| "imageGeneration"
	| "videoGeneration"
	| "audioGeneration"
	| "director"
	| "default";

/**
 * 工具栏按钮的图标标识。对齐官方各节点 `topActions` 的 `:icon`，
 * 同样只在视图层映射到具体图标组件。
 */
export type ToolIconName =
	| "text"
	| "panorama"
	| "brush"
	| "sun"
	| "rotate"
	| "grid"
	| "crop"
	| "pencil"
	| "photoScan"
	| "history"
	| "scissors"
	| "music"
	| "layers"
	| "gauge"
	| "upscale"
	| "director";

/** 节点工具栏上的一个动作。实现一次，可被多个节点按 id 共用。 */
export interface NodeToolDefinition {
	id: string;
	label: string;
	/** 按钮图标；官方 `topActions` / `topRightActions` 每个动作都带图标。 */
	icon: ToolIconName;
	/**
	 * 摆放方式，对齐官方各节点的实际做法：
	 * - `inline`：直接平铺在浮动工具栏上（官方图片/音频/视频节点的做法，按钮全可见）；
	 * - `menu`：收进一个下拉（官方只有视频节点的「截帧」是下拉）。
	 * 只决定摆放，不决定出现与否。
	 */
	group: "inline" | "menu";
	/**
	 * 位于分隔线的哪一侧，对应官方 nodeSkeleton 的 `topActions` / `topRightActions`：
	 * 左侧平铺节点动作，右侧放标记、截帧以及下载、全屏等通用图标。
	 */
	side: "left" | "right";
	/**
	 * 该工具需要节点具备哪种输出。
	 *
	 * 只决定**是否可用**，不决定**是否出现**——出现与否由节点自己的 `tools` 声明。
	 * 空数组表示不依赖输出（编辑文本、打开导演台），永远可用。
	 * 没有输出的节点仍会显示输出相关工具，但按钮置灰，和 Toonflow 一致：
	 * 用户能看到「这个节点能做什么」，而不是对着空工具栏猜。
	 */
	appliesTo: readonly NodeOutputKind[];
	/**
	 * 需要先选一档参数再执行时列在这里，视图会把它渲染成下拉。
	 *
	 * 声明式的好处是视图不必知道具体是哪个工具：有 `choices` 就出下拉，
	 * 没有就照常一键执行。`factor` 是「倍数」类参数（超分 2×/4×），
	 * 视图拿它按节点实际分辨率算出目标尺寸一起显示，避免用户猜；
	 * `mode` 是同类参数里的第二维（超分的快速/高质量），由工具自己解释。
	 */
	choices?: readonly NodeToolChoice[];
	/**
	 * 按输出种类覆盖 `choices`。
	 *
	 * 有些档位只对一种媒体成立：图片 4× 实测可用，视频 4× 走 FlashVSR 在 8G 卡上
	 * 跑不完也停不下来，那就不该摆在视频节点上让用户点。规则写在这里，视图不判断节点类型。
	 */
	choicesByKind?: Partial<Record<NodeOutputKind, readonly NodeToolChoice[]>>;
}

/**
 * 工具注册表。`WorkflowNodeView` 按 id 分发到具体面板或动作，
 * 一个工具只实现一次，多个节点共享。
 */
export const nodeTools = {
	editText: {
		id: "editText",
		label: "编辑文本",
		icon: "text",
		group: "inline",
		side: "left",
		appliesTo: [],
	},
	panorama: {
		id: "panorama",
		label: "全景取景",
		icon: "panorama",
		group: "inline",
		side: "left",
		appliesTo: ["image"],
	},
	panoramaImage: {
		id: "panoramaImage",
		label: "全景图",
		icon: "panorama",
		group: "inline",
		side: "left",
		appliesTo: ["image"],
	},
	history: {
		id: "history",
		label: "历史记录",
		icon: "history",
		group: "inline",
		side: "left",
		appliesTo: [],
	},
	inpaint: {
		id: "inpaint",
		label: "局部重绘",
		icon: "brush",
		group: "inline",
		side: "left",
		appliesTo: ["image"],
	},
	lighting: {
		id: "lighting",
		label: "打光",
		icon: "sun",
		group: "inline",
		side: "left",
		appliesTo: ["image"],
	},
	angle: {
		id: "angle",
		label: "多角度",
		icon: "rotate",
		group: "inline",
		side: "left",
		appliesTo: ["image"],
	},
	grid: {
		id: "grid",
		label: "宫格切分",
		icon: "grid",
		group: "inline",
		side: "left",
		appliesTo: ["image"],
	},
	// 官方把「标记」放在 topRightActions，和下载、全屏同侧，且只有图标。
	mark: {
		id: "mark",
		label: "标记",
		icon: "pencil",
		group: "inline",
		side: "right",
		appliesTo: ["image"],
	},
	crop: {
		id: "crop",
		label: "裁剪",
		icon: "crop",
		group: "inline",
		side: "left",
		appliesTo: ["image"],
	},
	trim: {
		id: "trim",
		label: "截取片段",
		icon: "scissors",
		group: "inline",
		side: "left",
		appliesTo: ["video"],
	},
	extractAudio: {
		id: "extractAudio",
		label: "提取音轨",
		icon: "music",
		group: "inline",
		side: "left",
		appliesTo: ["video"],
	},
	separate: {
		id: "separate",
		label: "分离音视频",
		icon: "layers",
		group: "inline",
		side: "left",
		appliesTo: ["video"],
	},
	// 官方把「截帧」三项放进 topRightActions 的下拉里，这里保持一致。
	captureCurrent: {
		id: "captureCurrent",
		label: "截取当前帧",
		icon: "photoScan",
		group: "menu",
		side: "right",
		appliesTo: ["video"],
	},
	captureFirst: {
		id: "captureFirst",
		label: "截取首帧",
		icon: "photoScan",
		group: "menu",
		side: "right",
		appliesTo: ["video"],
	},
	captureLast: {
		id: "captureLast",
		label: "截取尾帧",
		icon: "photoScan",
		group: "menu",
		side: "right",
		appliesTo: ["video"],
	},
	speed: {
		id: "speed",
		label: "保持音高变速",
		icon: "gauge",
		group: "inline",
		side: "left",
		appliesTo: ["audio"],
	},
	audioEditor: {
		id: "audioEditor",
		label: "剪辑音频",
		icon: "scissors",
		group: "inline",
		side: "left",
		appliesTo: ["audio"],
	},
	// 超分是后置增强：图片走单帧模型，视频走时序模型，避免逐帧放大导致闪烁。
	upscale: {
		id: "upscale",
		label: "超分",
		icon: "upscale",
		group: "inline",
		side: "left",
		appliesTo: ["image", "video"],
		// 图片两档都实测可用：2×→3072×2048、4×→6144×4096（另有一次 1312×1199→5248×4796）。
		choices: [
			{ id: "2x", label: "2× 超分", factor: 2 },
			{ id: "4x", label: "4× 超分", factor: 4 },
		],
		// 视频按实测成本分档（720P，8G 卡，含上传与回传的完整链路）：
		//   逐帧 Real-ESRGAN 2× 1.8 秒/帧（原生 2× 权重）、4× 8.7 秒/帧；
		//   FlashVSR 44.7–51.8 秒/帧，且有 8 分钟量级的固定初始化。
		// 默认给快速档；高质量档仍然保留，但要用户明确选，并照实说贵在哪。
		// 4× 只给快速档：逐帧可中断，实测 5120×2880 正常出片；
		// FlashVSR 的 4× 实测跑不完且 interrupt 无效，会一直占显卡。
		choicesByKind: {
			video: [
				{ id: "fast-2x", label: "2× 快速（逐帧，约 2 秒/帧）", factor: 2, mode: "fast" },
				{ id: "fast-4x", label: "4× 快速（逐帧，约 9 秒/帧）", factor: 4, mode: "fast" },
				{
					id: "quality-2x",
					label: "2× 高质量（FlashVSR，约 45 秒/帧）",
					factor: 2,
					mode: "quality",
				},
			],
		},
	},
	openDirector: {
		id: "openDirector",
		label: "打开导演台",
		icon: "director",
		group: "inline",
		side: "left",
		appliesTo: [],
	},
} as const satisfies Record<string, NodeToolDefinition>;

export type NodeToolId = keyof typeof nodeTools;

/** 工具的一档可选参数；`factor` 是倍数，`mode` 是同类参数里的第二维。 */
export interface NodeToolChoice {
	id: string;
	label: string;
	factor?: number;
	/** 视频超分用：fast 逐帧（快），quality 走 FlashVSR（慢但时序更稳）。 */
	mode?: "fast" | "quality";
}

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
	/** 画布左侧工具条里的名字。 */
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
	/** 该节点可用的工具，按显示顺序，对齐官方 topActions 的排列。 */
	tools: readonly NodeToolId[];
	/** 下拉菜单的按钮文案；缺省用「{noun}工具」。 */
	toolMenuLabel?: string;
	/**
	 * 这些类型的引用在该节点上最多只能连一条。
	 * 用于「音频生成只能引用一份图片或音频」这类按节点不同的连线约束。
	 */
	singleReferenceOf?: readonly NodeDataType[];
	/** 放大预览时是否显示取帧器。 */
	framePicker?: boolean;
	/** 选中时是否展开提示词/参数面板。 */
	expandedPanel?: boolean;
	/** 是否使用宽版尺寸（官方 360px）：生成类节点。 */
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
		// 顺序照官方 imageNode 的 topActions：全景图 → 局部重绘 → 打光 → 多角度 → 宫格切分 → 替换图片，标记在右侧。
		tools: [
			"panorama",
			"panoramaImage",
			"inpaint",
			"lighting",
			"angle",
			"grid",
			"crop",
			"upscale",
			"mark",
		],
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
		toolMenuLabel: "截帧",
		tools: [
			"extractAudio",
			"separate",
			"trim",
			"upscale",
			"captureCurrent",
			"captureFirst",
			"captureLast",
		],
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
		// 官方 audioNode：截取音轨 → 音频变速 → 替换音频。
		tools: ["audioEditor", "speed"],
		common: { replace: true },
	},
	imageGeneration: {
		type: "imageGeneration",
		label: "图片生成",
		noun: "图片",
		icon: "imageGeneration",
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
		// 官方 imageGeneration：与 imageNode 同序，多一个「历史记录」。
		tools: [
			"panorama",
			"panoramaImage",
			"inpaint",
			"lighting",
			"angle",
			"grid",
			"history",
			"crop",
			"upscale",
			"mark",
		],
		common: { replace: true },
	},
	videoGeneration: {
		type: "videoGeneration",
		label: "视频生成",
		noun: "视频",
		icon: "videoGeneration",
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
		toolMenuLabel: "截帧",
		// 官方 videoGeneration：提取音轨 → 分离音视频 → 截取片段 → 历史记录 → 替换视频。
		tools: [
			"extractAudio",
			"separate",
			"trim",
			"history",
			"upscale",
			"captureCurrent",
			"captureFirst",
			"captureLast",
		],
		common: { replace: true },
	},
	audioGeneration: {
		type: "audioGeneration",
		label: "音频生成",
		noun: "音频",
		icon: "audioGeneration",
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
		tools: ["audioEditor", "speed"],
		common: { replace: true },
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
			// 导演台自己会产出：截图可以当图片用，导出视频可以当视频用。
			// 两个端口分开，下游连线时才知道引用的是哪一种。
			{ id: "capture", type: "source", dataType: "IMAGE", label: "截图" },
			{ id: "video", type: "source", dataType: "VIDEO", label: "视频" },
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

/** 画布左侧工具条的分组顺序与标题。 */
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

/** 节点在画布上的两档标准宽度（px），官方节点壳同款。 */
export const NODE_CANVAS_WIDTH = { narrow: 220, wide: 360 } as const;

/**
 * 节点在画布上的默认宽度；已加载的图片/视频按 workflowMediaLayout 适配。
 *
 * 空节点渲染与自动排布的未测量兜底从这里取，避免各处再手抄
 * 「`type.endsWith("Generation") ? 360 : 220`」这类副本。
 */
export function nodeCanvasWidth(type: string): number {
	return getNodeCapability(type).wide ? NODE_CANVAS_WIDTH.wide : NODE_CANVAS_WIDTH.narrow;
}

/**
 * 节点承载的内容种类：由输出端口推出，没有输出端口时看输入端口。
 *
 * 与「当前输出」不同：一个空的视频节点仍然是视频节点，
 * 所以工具出现与否用它判断，可用与否才看当前输出。
 */
export function nodeContentKind(capability: NodeCapability): NodeOutputKind | undefined {
	const handles = capability.handles;
	const reference =
		handles.find((handle) => handle.type === "source") ??
		handles.find((handle) => handle.type === "target");
	const dataType = Array.isArray(reference?.dataType) ? reference.dataType[0] : reference?.dataType;
	return nodeOutputKindOfDataType(dataType);
}

/**
 * 从节点的端口推出它能承载的素材种类，供素材选择器决定只列哪一类素材。
 * 文本节点按图片处理，因为选择器只有图片/视频/音频三类素材。
 */
export function nodeMediaKindOf(type: string): "image" | "video" | "audio" {
	const kind = nodeContentKind(getNodeCapability(type));
	return kind === "video" || kind === "audio" ? kind : "image";
}

/** 是否是可运行的生成节点；文字、图片、视频、音频生成节点统一看设置类型。 */
export function isGenerationNodeType(type: string): boolean {
	return Boolean(getNodeCapability(type).settingsKind);
}

/** 设置页里一个可开关的画布能力。 */
export interface ManageableNodeTool {
	id: NodeToolId;
	label: string;
	icon: ToolIconName;
	/** 该工具需要节点具备哪种输出；空表示不挑媒体种类。 */
	appliesTo: readonly NodeOutputKind[];
}

/**
 * 「画布节点」设置页里可以逐个开关的能力清单。
 *
 * 从注册表派生，不手抄：新增工具自动出现，删掉工具自动消失。
 * 平台默认节点（文本/图片/视频/音频/各类生成/导演台）本身不在这里——
 * 它们是画布的基础，禁掉只会让用户丢掉入口却不减少任何东西。
 */
export function listManageableNodeTools(): ManageableNodeTool[] {
	const used = new Set<string>();
	for (const capability of Object.values(nodeCapabilities)) {
		if (capability.legacy) continue;
		for (const id of capability.tools) used.add(id);
	}
	return (Object.values(nodeTools) as NodeToolDefinition[])
		.filter((tool) => used.has(tool.id))
		.map((tool) => ({
			id: tool.id as NodeToolId,
			label: tool.label,
			icon: tool.icon,
			appliesTo: tool.appliesTo,
		}));
}

/** 一个工具在当前节点上的可用状态。 */
export interface ResolvedNodeTool {
	id: NodeToolId;
	label: string;
	/** 按钮图标；视图据此渲染，不再按工具 id 判断。 */
	icon: ToolIconName;
	/** 工具所属分组，决定铺在工具栏上还是收进下拉菜单。 */
	group: NodeToolDefinition["group"];
	/** 位于分隔线哪一侧，对应官方 topActions / topRightActions。 */
	side: NodeToolDefinition["side"];
	/** 节点当前有该工具需要的输出；无输出的节点仍显示按钮，但这里是 false。 */
	enabled: boolean;
	/** 需要先选一档参数的工具带出它的选项；视图据此渲染下拉。 */
	choices?: readonly NodeToolChoice[];
}

/** 解析后的节点能力：通用动作 + 该节点的全部工具。 */
export interface ResolvedNodeCapability {
	capability: NodeCapability;
	common: CommonNodeActions;
	kind?: NodeOutputKind;
	/** 节点声明的全部工具，按官方 topActions 顺序。 */
	tools: ResolvedNodeTool[];
}

/**
 * 解析一个节点当前的能力集合。
 *
 * - 工具**出现与否**只看节点声明的 `tools`，所以空节点也能看到完整的功能清单；
 * - 工具**可用与否**看 `appliesTo` 与当前输出种类是否匹配，空节点上的媒体工具置灰；
 * - `common` 由默认值与节点覆盖合并而来。
 */
export function resolveNodeCapabilities({
	type,
	outputKind,
	disabledTools,
}: {
	type: string;
	outputKind?: NodeOutputKind;
	/**
	 * 用户在「画布节点」设置里关掉的能力标识。
	 * 只让工具不再出现，不碰节点已有的数据与输出。
	 */
	disabledTools?: readonly string[];
}): ResolvedNodeCapability {
	const capability = getNodeCapability(type);
	// 摆放顺序沿用节点自己在 `tools` 里的声明（已按官方 topActions 排序），这里不再重排；
	// 视图只按 `group` 决定「平铺」还是「收进下拉」。
	const tools = capability.tools
		.filter((id) => id in nodeTools)
		.filter((id) => !disabledTools?.includes(id))
		.map((id) => {
			const tool: NodeToolDefinition = nodeTools[id];
			return {
				id,
				label: tool.label,
				icon: tool.icon,
				group: tool.group,
				side: tool.side,
				enabled:
					tool.appliesTo.length === 0 || (outputKind ? tool.appliesTo.includes(outputKind) : false),
				choices: (outputKind ? tool.choicesByKind?.[outputKind] : undefined) ?? tool.choices,
			};
		});
	return {
		capability,
		common: { ...defaultCommonActions, ...capability.common },
		kind: outputKind,
		tools,
	};
}
