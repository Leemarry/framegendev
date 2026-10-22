import type { AgentAttentionItem } from "@/api/types/agent";
import type { AgentRuntimeACPPermissionRequest } from "@/domains/agent/api/agent";
import { isDesktopRuntime } from "@/shared/lib/api-base";
import { showDesktopNotification } from "@/shared/desktop/actions";

export type AgentPermissionNotificationResult = "shown" | "fallback";

interface SystemNotificationInput {
	title: string;
	body: string;
	tag: string;
	group: string;
}

/**
 * 系统通知的唯一出口。
 *
 * 桌面壳和浏览器两条路都要试：桌面壳走原生通知，浏览器走 Notification API，
 * 都不行就返回 "fallback" 让调用方退回应用内 toast。权限确认和跨项目待确认
 * 只是文案不同，通道逻辑没必要各写一份。
 */
const showSystemNotification = async (
	input: SystemNotificationInput,
	onClick: () => void,
): Promise<AgentPermissionNotificationResult> => {
	if (isDesktopRuntime()) {
		const shown = await showDesktopNotification({
			title: input.title,
			body: input.body,
			group: input.group,
			autoCancel: true,
			onClick,
		});
		if (shown) return "shown";
	}

	if (!supportsSystemNotifications()) return "fallback";

	const permission =
		Notification.permission === "default"
			? await Notification.requestPermission()
			: Notification.permission;
	if (permission !== "granted") return "fallback";

	const notification = new Notification(input.title, {
		body: input.body,
		requireInteraction: true,
		tag: input.tag,
	});
	notification.onclick = () => {
		onClick();
		notification.close();
	};
	return "shown";
};

export const showAgentPermissionSystemNotification = (
	request: AgentRuntimeACPPermissionRequest,
	onClick: () => void,
): Promise<AgentPermissionNotificationResult> =>
	showSystemNotification(
		{
			title: "Agent 等待权限确认",
			body: permissionNotificationBody(request),
			tag: `agent-permission-${request.requestId}`,
			group: "agent-permissions",
		},
		onClick,
	);

/**
 * 跨项目待确认的系统通知。
 *
 * 文案必须带项目名：用户正在别的项目里，只说「有事项等你确认」会让他不知道
 * 该去哪儿，通知就白发了。
 */
export const showAgentAttentionSystemNotification = (
	item: AgentAttentionItem,
	onClick: () => void,
): Promise<AgentPermissionNotificationResult> =>
	showSystemNotification(
		{
			title: item.kind === "generation_plan" ? "生成参数等你确认" : "有事项等你确认",
			body: truncateNotificationText(`${item.projectName}：${item.title || "有一个确认在等你"}`),
			tag: `agent-attention-${item.id}`,
			group: "agent-attention",
		},
		onClick,
	);

const supportsSystemNotifications = () =>
	typeof window !== "undefined" && "Notification" in window && typeof Notification === "function";

const permissionNotificationBody = (request: AgentRuntimeACPPermissionRequest) => {
	const title = request.toolCall?.title || request.toolCall?.id || "工具调用";
	return truncateNotificationText(`智能体请求执行 ${title}，需要确认后继续。`);
};

const truncateNotificationText = (value: string) =>
	value.length > 180 ? `${value.slice(0, 177)}...` : value;
