/**
 * 「这条提示词用在哪里」的用户侧说明。
 *
 * 光有 ID 和文件名，用户不知道自己改的东西影响哪个页面。这里为每条提示词
 * 登记：出现在哪个页面、点什么才会触发、改完能看到什么差别，并给出一张
 * 示意图的版式，供面板弹窗渲染。文案只写用户能看懂的话，不写函数名。
 */
export type SystemPromptUsageLayout =
	/** 输入框 + 发送按钮 */
	| "composer"
	/** 居中弹窗 */
	| "dialog"
	/** 左列表 + 右编辑 */
	| "editor"
	/** 对话气泡 */
	| "chat"
	/** 横向分镜轨道 */
	| "timeline";

export interface SystemPromptUsage {
	/** 一句话结论：它影响哪个功能。 */
	summary: string;
	/** 用户在哪一页能看到它出现。 */
	scene: string;
	/** 点什么按钮、在哪个框里输入才会用到它。 */
	trigger: string;
	/** 改完之后用户能看到的差别。 */
	effect: string;
	/** 示意图版式。 */
	layout: SystemPromptUsageLayout;
	/** 示意图里高亮区的一句话标注。 */
	callout: string;
	/** 后台自动生效，用户没有可以直接点的入口。 */
	automatic?: boolean;
}

const usageFallback: SystemPromptUsage = {
	automatic: true,
	callout: "运行时自动附加",
	effect: "影响下一次调用模型时的提示词内容。",
	layout: "chat",
	scene: "由程序在调用模型时自动附加",
	summary: "这条指令在后台自动生效，界面上没有单独的入口。",
	trigger: "不需要手动触发。",
};

const systemPromptUsage: Record<string, SystemPromptUsage> = {
	AGENTS: {
		callout: "每轮对话固定放在最前面",
		effect: "改完之后，智能体的做事方式按新指令执行；同一轮已经发出的消息不受影响。",
		layout: "chat",
		scene: "项目里任意对话（工作台右侧 Agent 面板、智能体页）",
		summary: "智能体每次对话都会先读到这份指令，相当于它的工作守则。",
		trigger: "在项目里给 Drami 发任意一条消息就会带上。",
	},
	TOOLS: {
		callout: "紧跟在 AGENTS.md 之后一起注入",
		effect: "改完之后，智能体挑选和串联工具的偏好随之改变。",
		layout: "chat",
		scene: "同上，智能体对话时自动追加",
		summary: "告诉智能体在多个工具之间怎么选择、怎么接着上一轮往下做。",
		trigger: "不需要手动触发，由程序在拼装系统指令时追加。",
	},
	DOCUMENT_RULES: {
		automatic: true,
		callout: "只读，跟着系统指令一起下发",
		effect: "不可编辑；如需调整请联系维护者改内置资产。",
		layout: "editor",
		scene: "文档类操作：写正文、@ 引用章节、按章节出图",
		summary: "规定文档分类、二级标题的资源和章节编号规则，保证各种写作与出图能对上。",
		trigger: "智能体读写文档、按章节生成时生效。",
	},
	PROMPT_OPTIMIZE: {
		callout: "点「优化提示词」后改写的就是这里",
		effect: "改完之后，优化出来的提示词风格、详略和约束随之变化。",
		layout: "composer",
		scene: "生成工作台（图片 / 视频 / 音频 / 文本）的「优化提示词」设置区",
		summary: "把你随手写下的一句话，改写成能直接交给模型的完整提示词。",
		trigger: "打开生成设置里的「优化提示词」，或在批量生成设置里勾上同名开关。",
	},
	DIRECTOR_PLANNER: {
		callout: "助手给你的分镜方案由它生成",
		effect: "改完之后，规划出的镜头数量、节奏和描述细度会变。",
		layout: "timeline",
		scene: "导演台（分镜工作台）右侧的「AI 场景助手」",
		summary: "让 AI 把一段剧情拆成可以照着拍的镜头列表。",
		trigger: "在导演台打开「AI 场景助手」，描述要拍的内容并发送。",
	},
	TEXT_REWRITE: {
		callout: "弹窗里给出的改写结果",
		effect: "改完之后，AI 改写的语气、长度和保留项随之变化。",
		layout: "dialog",
		scene: "画布节点提示词面板的「AI 改写」弹窗",
		summary: "把节点里已有的提示词换个说法，保留原意但更合适出图。",
		trigger: "在画布节点上点「AI 改写」，或在工作流文本改写对话框里提交。",
	},
	CAPTION_TRANSLATION: {
		callout: "翻译出来的字幕文本",
		effect: "改完之后，字幕翻译的断句、语气和术语处理随之变化。",
		layout: "editor",
		scene: "剪辑台（时间线）→ 字幕检查器 →「翻译字幕」",
		summary: "把现有字幕翻译成目标语言，并保持时间和断句不变。",
		trigger: "选中字幕，设置目标语言，点「翻译字幕」。",
	},
	NLE_EDIT_ASSISTANT: {
		callout: "剪辑助手给出的方案",
		effect: "改完之后，助手给的操作方案和组织方式会变。",
		layout: "chat",
		scene: "剪辑台右侧的「Drami 剪辑助手」",
		summary: "把一句话的剪辑要求转成可执行的剪辑方案。",
		trigger: "在剪辑台的 Drami 剪辑助手里描述想要的剪辑效果。",
	},
	VIDEO_PROMPT_OPTIMIZE: {
		callout: "视频页点「优化提示词」走的就是这一条",
		effect:
			"改完之后，视频提示词的镜头、时长、光色与氛围描述随之变化；分镜视频也以这条为基准，直接按它自己的规则改写。出图仍按「提示词优化助手」执行。",
		layout: "composer",
		scene: "视频工作台（文生视频 / 图生视频）的「优化提示词」",
		summary: "把一句拍摄想法扩写成带场景、分镜、氛围和数值参数的视频提示词，只用于视频。",
		trigger: "在视频生成页打开「优化提示词」后点优化。",
	},
	STORYBOARD_OPTIMIZE: {
		callout: "分镜结构附加约束（当前视频优化未追加）",
		effect:
			"保留段标题、镜头编号、时长、台词与「字段：值」结构；当前分镜视频优化只走视频提示词优化助手，本条不参与本次改写。",
		layout: "composer",
		scene: "分镜优化的预留附加约束",
		summary: "在优化之后追加分镜结构约束，保留时长、台词和字段行。",
		trigger: "预留，当前不在视频优化请求里追加。",
	},
	TEXT_UTILITY: {
		automatic: true,
		callout: "后台文本执行器的通用规则",
		effect: "改它会影响所有走这条通道的文本任务，波及面较大。",
		layout: "chat",
		scene: "后台：提示词优化、字幕翻译、文本改写共用的文本执行器",
		summary: "约束后台文本模型能用哪些工具、按什么格式回话。",
		trigger: "任何一次文本调用都会带上。",
	},
	AGENT_FINAL_MESSAGE: {
		automatic: true,
		callout: "只在智能体没给出回复时补一句",
		effect: "改完之后，收尾话术和汇报格式随之变化。",
		layout: "chat",
		scene: "后台：智能体一轮结束却没有可展示回复时",
		summary: "让智能体在收尾时补一条能看懂的结论，而不是什么都不说。",
		trigger: "不需要手动触发。",
	},
	AGENT_PERSONA: {
		automatic: true,
		callout: "智能体自我介绍的那句身份",
		effect: "改完之后，智能体怎么称呼自己、怎么描述身份随之变化。",
		layout: "chat",
		scene: "后台：智能体身份短句",
		summary: "一句话说明智能体是谁、在什么工作区里干活。",
		trigger: "不需要手动触发。",
	},
	SESSION_TITLE: {
		automatic: true,
		callout: "历史会话列表里的标题",
		effect: "改完之后，自动生成的会话标题风格随之变化。",
		layout: "chat",
		scene: "后台：会话结束后自动起标题，显示在侧栏历史会话里",
		summary: "为一段对话自动取一个短标题，方便在历史列表里认出来。",
		trigger: "不需要手动触发。",
	},
};

/** 取某条提示词的使用说明；没有登记时给一段保守的兜底文案。 */
export const systemPromptUsageFor = (id: string): SystemPromptUsage =>
	systemPromptUsage[id] ?? usageFallback;

/** 已登记使用说明的提示词 ID，供测试核对与新增提示词时参考。 */
export const registeredSystemPromptUsageIds = Object.keys(systemPromptUsage).sort();
