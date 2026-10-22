import type { AgentConversationStatus } from "@/domains/agent/stores/types";

/**
 * Drami 助手的姿态，取自官方 `agent-core-mascot` 的 pose 集合，外加我们自己的
 * 「通知」。
 *
 * 姿态是运行时状态的投影（运行中→执行、等待授权→等待、结束→完成、
 * 失败→异常、闲置→静候、别处有待确认→通知）。「思考」没有对应的服务端状态，
 * 只由设置页「Drami 动效」手动预览，避免凭空猜测运行阶段。
 */
export type DramiPose =
	| "idle"
	| "thinking"
	| "working"
	| "waiting"
	| "success"
	| "error"
	| "notify";

export const dramiPoses: readonly DramiPose[] = [
	"idle",
	"thinking",
	"working",
	"waiting",
	"success",
	"error",
	"notify",
];

/**
 * 后加姿态对宠物包的回落。
 *
 * `PetDefinition.themes` / `.motion` 是按姿态映射的，直接往姿态表里加一项
 * 会让所有已导入的宠物包校验失败。这里声明「这个姿态可以缺省，缺省时用哪个
 * 姿态顶替」，校验器和渲染器都只认这一张表，所以兼容逻辑只有一份。
 *
 * 用 `as const` 而不是显式类型，是为了让 `DramiOptionalPose` 能从这张表里
 * 直接推导出来 —— 加姿态时只改这里，不用再同步第二份清单。
 */
export const dramiPoseFallbacks = {
	notify: "waiting",
} as const satisfies Partial<Record<DramiPose, DramiPose>>;

/** 允许宠物包缺省的姿态（在 `dramiPoseFallbacks` 里声明过的）。 */
export type DramiOptionalPose = keyof typeof dramiPoseFallbacks;

/** 宠物包必须自带的姿态：全部姿态减去可缺省的那些。 */
export type RequiredDramiPose = Exclude<DramiPose, DramiOptionalPose>;

/** 宠物包必须自带的姿态清单，供校验器和提示词模板共用。 */
export const requiredDramiPoses: readonly RequiredDramiPose[] = dramiPoses.filter(
	(pose): pose is RequiredDramiPose => !(pose in dramiPoseFallbacks),
);

/** 该姿态是否允许宠物包缺省（在 `dramiPoseFallbacks` 里声明过回落）。 */
export const dramiPoseHasFallback = (pose: DramiPose): pose is DramiOptionalPose =>
	pose in dramiPoseFallbacks;

/** 沿回落链取到可用的替代姿态；没有声明回落的姿态直接用 `idle`。 */
export const fallbackDramiPose = (pose: DramiPose): DramiPose =>
	dramiPoseHasFallback(pose) ? dramiPoseFallbacks[pose] : "idle";

export const dramiPoseLabels: Record<DramiPose, string> = {
	idle: "静候",
	thinking: "思考",
	working: "执行",
	waiting: "等待",
	success: "完成",
	error: "异常",
	notify: "通知",
};

export const dramiPoseDescriptions: Record<DramiPose, string> = {
	idle: "呼吸般轻轻起伏，触须、尾巴或发束缓慢摆动。",
	thinking: "身体微微前倾，配色转为冷静的思考蓝。",
	working: "摆动加速，进入全力工作的节奏。",
	waiting: "侧身等待回应，动作放缓但保持警觉。",
	success: "向上欢快跃起，双眼化成弯弯的笑眼。",
	error: "受惊抖动后闪避，双眼切换为告警。",
	notify: "短促摇摆提醒，配色转为明亮的提醒橙，示意有消息等你处理。",
};

/** 完成与异常属于一次性收尾姿态，停留这么久后回到静候。 */
export const dramiTerminalPoseMs = 6000;

export const isTerminalDramiPose = (pose: DramiPose): boolean =>
	pose === "success" || pose === "error";

export interface DramiPoseInput {
	running: boolean;
	awaitingPermission: boolean;
	lastRunStatus?: AgentConversationStatus | null;
	/** 别处（可能是其他项目）有待确认的事项。 */
	hasAttention?: boolean;
}

/**
 * 把当前会话状态映射成一个姿态。
 *
 * 当前会话自身的状态优先：正在跑或正在等授权时，用小宠物表达「本会话在忙」比
 * 表达「别处有通知」更贴身；只有在当前会话空闲时才让位给跨项目通知。
 */
export const resolveDramiPose = ({
	running,
	awaitingPermission,
	lastRunStatus,
	hasAttention = false,
}: DramiPoseInput): DramiPose => {
	if (awaitingPermission) return "waiting";
	if (running) return "working";
	if (hasAttention) return "notify";
	switch (lastRunStatus) {
		case "completed":
			return "success";
		case "failed":
		case "interrupted":
		case "cancelled":
		case "paused":
			return "error";
		default:
			return "idle";
	}
};

/** 按顺序取相邻姿态，用于设置页的自动轮播和上一个/下一个。 */
export const nextDramiPose = (pose: DramiPose, delta: number): DramiPose => {
	const index = dramiPoses.indexOf(pose);
	const length = dramiPoses.length;
	if (index < 0) return dramiPoses[0];
	return dramiPoses[(((index + delta) % length) + length) % length];
};
