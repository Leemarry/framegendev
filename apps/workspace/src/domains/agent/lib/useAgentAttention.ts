import useSWR from "swr";
import type { AgentAttentionItem } from "@/api/types/agent";
import { agentAttentionKey, listAgentAttention } from "@/domains/agent/api/agent";

/**
 * 待确认中心的轮询间隔。
 *
 * 待确认事项是「agent 停下来等人」这种低频事件，不需要 SSE；10 秒一次足够让
 * 用户在处理别的项目时及时看到角标亮起，也不会给后端造成压力。
 */
const attentionRefreshIntervalMs = 10_000;

/**
 * 读取跨项目的待确认事项。
 *
 * 这是待确认中心的唯一数据源：mascot 角标、Drami「通知」姿态和抽屉都从这里取，
 * 不各自再算一遍。失败时返回空数组并保留上一次的数据（SWR 语义），因为把角标
 * 闪没比短暂陈旧更糟。
 *
 * 返回前校验形状：这个 hook 挂在全局壳上，一次畸形响应不该让整个工作台白屏。
 */
export const useAgentAttention = () => {
	const { data, error, isLoading, mutate } = useSWR<AgentAttentionItem[]>(
		agentAttentionKey,
		listAgentAttention,
		{
			refreshInterval: attentionRefreshIntervalMs,
			revalidateOnFocus: true,
			// 读失败不该把已知的待确认事项清空：宁可短暂过期，也不要让用户
			// 以为「没有事情等我」。
			keepPreviousData: true,
		},
	);

	const items = Array.isArray(data) ? data : [];
	return {
		items,
		count: items.length,
		hasAttention: items.length > 0,
		error,
		isLoading,
		refresh: mutate,
	};
};
