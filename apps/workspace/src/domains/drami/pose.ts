import type { AgentConversationStatus } from "@/domains/agent/stores/types";

/**
 * Drami 助手的六种姿态，取自官方 `agent-core-mascot` 的 pose 集合。
 *
 * 姿态是运行时状态的投影（运行中→执行、等待授权→等待、结束→完成、
 * 失败→异常、闲置→静候）。「思考」没有对应的服务端状态，只由设置页
 * 「Drami 动效」手动预览，避免凭空猜测运行阶段。
 */
export type DramiPose = "idle" | "thinking" | "working" | "waiting" | "success" | "error";

export const dramiPoses: readonly DramiPose[] = [
	"idle",
	"thinking",
	"working",
	"waiting",
	"success",
	"error",
];

export const dramiPoseLabels: Record<DramiPose, string> = {
	idle: "静候",
	thinking: "思考",
	working: "执行",
	waiting: "等待",
	success: "完成",
	error: "异常",
};

export const dramiPoseDescriptions: Record<DramiPose, string> = {
	idle: "呼吸般轻轻起伏，触须、尾巴或发束缓慢摆动。",
	thinking: "身体微微前倾，配色转为冷静的思考蓝。",
	working: "摆动加速，进入全力工作的节奏。",
	waiting: "侧身等待回应，动作放缓但保持警觉。",
	success: "向上欢快跃起，双眼化成弯弯的笑眼。",
	error: "受惊抖动后闪避，双眼切换为告警。",
};

/** 完成与异常属于一次性收尾姿态，停留这么久后回到静候。 */
export const dramiTerminalPoseMs = 6000;

export const isTerminalDramiPose = (pose: DramiPose): boolean =>
	pose === "success" || pose === "error";

export interface DramiPoseInput {
	running: boolean;
	awaitingPermission: boolean;
	lastRunStatus?: AgentConversationStatus | null;
}

/** 把当前会话状态映射成一个姿态。 */
export const resolveDramiPose = ({
	running,
	awaitingPermission,
	lastRunStatus,
}: DramiPoseInput): DramiPose => {
	if (awaitingPermission) return "waiting";
	if (running) return "working";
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
