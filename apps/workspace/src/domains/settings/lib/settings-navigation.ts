import {
	Blocks,
	Box,
	ChartNoAxesCombined,
	Cloud,
	Download,
	FolderOpen,
	Globe,
	HardDrive,
	Keyboard,
	KeyRound,
	PackageOpen,
	ScrollText,
	SlidersHorizontal,
	Sparkles,
	SquareStack,
	UserRound,
	Video,
} from "lucide-react";

export const pendingSettingsPages = {
	"comfyui-local": {
		title: "本地 ComfyUI",
		status: "待开发",
		task: "TASK-120",
		description: "尚未接入本地 ComfyUI 安装检测、启动及工作流执行协议。",
	},
	"comfyui-cloud": {
		title: "云端 ComfyUI",
		status: "待接入",
		task: "TASK-120",
		description: "云端实例与工作流服务尚未接入，当前无法查询、创建或启动云端实例。",
	},
	"mg-animation": {
		title: "MG 动画",
		status: "待开发",
		task: "TASK-120",
		description: "MG 动画运行时的安装、任务执行与进度协议尚未接入。",
	},
	extensions: {
		title: "Agent 扩展",
		status: "待开发",
		task: "TASK-110",
		description: "扩展安装与诊断协议尚待实现。已有 Codex 技能和智能体指令可继续管理。",
	},
	"feishu-agent": {
		title: "飞书 Agent",
		status: "待接入",
		task: "TASK-110",
		description: "飞书连接、凭据验证和消息服务尚未接入。当前不会向外部发送消息。",
	},
} as const;

export type PendingSettingsTab = keyof typeof pendingSettingsPages;

export const isPendingSettingsTab = (value: string): value is PendingSettingsTab =>
	Object.hasOwn(pendingSettingsPages, value);

export const officialSettingsGroups = [
	{
		label: "工作区",
		items: [
			{ value: "account", label: "账户", icon: UserRound },
			{ value: "billing", label: "用量分析", icon: ChartNoAxesCombined },
			{ value: "appearance", label: "基础设置", icon: SlidersHorizontal },
			{ value: "generation-logs", label: "生成日志", icon: ScrollText },
			{ value: "browser", label: "浏览器设置", icon: Globe },
			{ value: "storage", label: "存储管理", icon: FolderOpen },
			{ value: "shortcuts", label: "快捷键", icon: Keyboard },
			{ value: "updates", label: "应用更新", icon: Download },
		],
	},
	{
		label: "生成服务",
		items: [
			{ value: "comfyui-local", label: "本地 ComfyUI", icon: Box },
			{ value: "comfyui-cloud", label: "云端 ComfyUI", icon: Cloud },
			{ value: "mg-animation", label: "MG 动画", icon: Video },
			{ value: "installation", label: "安装设置", icon: HardDrive },
		],
	},
	{
		label: "生成配置",
		items: [
			{ value: "model-access", label: "模型接入", icon: KeyRound },
			{ value: "canvas-nodes", label: "画布节点", icon: SquareStack },
			{ value: "extensions", label: "Agent 扩展", icon: Blocks },
			{ value: "feishu-agent", label: "飞书 Agent", icon: Globe },
			{ value: "prompt-packs", label: "技能包", icon: PackageOpen },
			{ value: "drami-motion", label: "Drami 动效", icon: Sparkles },
		],
	},
];

export const existingExtensionSettingsLinks = [
	{ value: "codex-skills", label: "Codex 技能", icon: Blocks },
	{ value: "prompt-packs", label: "技能包管理", icon: PackageOpen },
	{ value: "instructions", label: "智能体指令", icon: SlidersHorizontal },
];
