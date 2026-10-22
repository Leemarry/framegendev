import type { AgentAttentionItem, AgentAttentionKind } from "@/api/types/agent";

/**
 * 跨项目待确认事项的展示逻辑。
 *
 * 这里只放纯函数：文案、计数、从合成 id 里还原真实记录 id。组件和数据源都
 * 从这里取，避免「抽屉里一套文案、角标里另一套」。
 */

export const attentionKindLabels: Record<AgentAttentionKind, string> = {
	generation_plan: "生成参数确认",
	selection: "表单待填写",
	permission_request: "工具调用授权",
	document_tool_approval: "文档改动审批",
};

/** 每种事项的后果，用于在抽屉里解释「为什么必须点一下」。 */
export const attentionKindHints: Record<AgentAttentionKind, string> = {
	generation_plan: "确认后才会真正提交生成并计费。",
	selection: "不填这张表单，那轮对话不会继续。",
	permission_request: "不授权，当前对话会一直停在这里。",
	document_tool_approval: "不审批，文档改动不会写入。",
};

/**
 * 从服务端给的合成 id 里取出底层记录 id。
 *
 * 服务端返回的 `id` 形如 `generation_plan:<selectionId>`，前缀用来区分种类；
 * 调具体接口时要还原成裸 id。
 */
export const attentionTargetID = (item: AgentAttentionItem): string => {
	const prefix = `${item.kind}:`;
	return item.id.startsWith(prefix) ? item.id.slice(prefix.length) : item.id;
};

/**
 * 事项所属的那次运行已经结束时，给用户的说明。
 *
 * 落库的确认会比跑它的进程活得久：服务重启后条目还在，但会话已被启动对账
 * 标成 paused，点进去没有会话接单。所以这里必须直说「需要重新发起」，
 * 而不是让人以为点一下就能继续。
 *
 * 返回 null 表示这条仍然可以正常处理。
 */
export const attentionSessionNotice = (item: AgentAttentionItem): string | null => {
	if (!item.sessionEnded) return null;
	if (item.sessionState === "paused") return "该对话已暂停（应用重启过），需重新发起";
	return "该对话已结束，需重新发起";
};

/**
 * 角标数字：等待处理的「事项」数量。
 *
 * 用事项数而不是 `itemCount` 之和 —— 待确认中心要回答「有几处地方在等我」，
 * 一次批量生成 20 张仍然只是一处需要点确认。所以这个数就是 `items.length`，
 * 由调用方直接用，不再包一层同义函数。
 */

/** 每个项目各有多少处待确认，用于在抽屉里分组显示。 */
export const groupAttentionByProject = (
	items: readonly AgentAttentionItem[],
): Array<{ projectId: string; projectName: string; items: AgentAttentionItem[] }> => {
	const groups = new Map<
		string,
		{ projectId: string; projectName: string; items: AgentAttentionItem[] }
	>();
	for (const item of items) {
		const group = groups.get(item.projectId);
		if (group) {
			group.items.push(item);
		} else {
			groups.set(item.projectId, {
				projectId: item.projectId,
				projectName: item.projectName,
				items: [item],
			});
		}
	}
	return [...groups.values()];
};

/**
 * 把等待时长写成人话（「3 分钟前」）。
 *
 * 待确认事项的价值随时间下降，所以要把「等了多久」摆在明面上；时间戳解析
 * 失败时返回空串，由调用方决定不显示，而不是显示 NaT 之类的噪声。
 */
export const formatAttentionAge = (createdAt: string, now: number = Date.now()): string => {
	const timestamp = Date.parse(createdAt);
	if (Number.isNaN(timestamp)) return "";
	const minutes = Math.floor(Math.max(0, now - timestamp) / 60_000);
	if (minutes < 1) return "刚刚";
	if (minutes < 60) return `${minutes} 分钟前`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours} 小时前`;
	return `${Math.floor(hours / 24)} 天前`;
};
