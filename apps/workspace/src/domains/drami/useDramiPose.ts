import { useEffect, useState } from "react";
import { dramiTerminalPoseMs, isTerminalDramiPose, resolveDramiPose, type DramiPose } from "./pose";
import { selectAgentActiveConversation, useAgentStore } from "@/domains/agent/stores";

/**
 * 把当前 Agent 会话状态投影成 Drami 姿态。
 *
 * 运行中→执行、等待授权→等待、闲置→静候；完成和异常会停留几秒再回落到
 * 静候，避免任务一结束姿态就立刻消失。
 */
export function useDramiPose(): DramiPose {
	const running = useAgentStore((state) => state.isRunning);
	const awaitingPermission = useAgentStore((state) => state.permissionRequests.length > 0);
	const lastRunStatus = useAgentStore((state) => selectAgentActiveConversation(state)?.status);
	const pose = resolveDramiPose({ running, awaitingPermission, lastRunStatus });
	const [settled, setSettled] = useState<DramiPose | null>(null);

	useEffect(() => {
		if (!isTerminalDramiPose(pose)) {
			setSettled(null);
			return;
		}
		setSettled(pose);
		const timer = window.setTimeout(() => setSettled("idle"), dramiTerminalPoseMs);
		return () => window.clearTimeout(timer);
	}, [pose]);

	return settled ?? pose;
}
