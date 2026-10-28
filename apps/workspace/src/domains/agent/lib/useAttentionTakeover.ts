import { useCallback } from "react";
import type { AgentAttentionItem } from "@/api/types/agent";
import { createAgentSession } from "@/domains/agent/api/agent";
import { useAgentAttention } from "@/domains/agent/lib/useAgentAttention";
import { useAgentSessionNavigation } from "@/domains/agent/lib/useAgentSessionNavigation";
import { useAgentLayoutStore } from "@/lib/stores/agent-layout";

/**
 * 待确认的处理入口：把聊天框就地切到那条会话上。
 *
 * 不跳项目首页、不弹右侧抽屉、不代用户提交——用户点完就停在待确认那条会话里，
 * 确认动作由那条会话原生的确认卡完成（服务端对 route/参数/session 校验
 * fail-closed，选项也只活在宿主会话内存里，绕不过去）。
 *
 * 记住来处是这个体验的前提：确认完要能一键回去，刷新也不能把人困在别人项目里。
 * 导航本身由 `useAgentSessionNavigation` 统一实现，这里只保留待确认特有的分支。
 */
export const useAttentionTakeover = () => {
	const { items, count } = useAgentAttention();
	const { openSession, projectNameOf } = useAgentSessionNavigation();

	const takeover = useCallback(
		(item: AgentAttentionItem) => {
			if (!item.sessionId) return;
			openSession({
				projectId: item.projectId,
				projectName: item.projectName,
				sessionId: item.sessionId,
			});
		},
		[openSession],
	);

	/**
	 * 失效确认的会话已经结束，原确认无法恢复；建一个新会话并落到那里，
	 * 让用户从同一项目、同一入口重新发起，而不是点进一个不存在的会话。
	 */
	const restart = useCallback(
		async (item: AgentAttentionItem) => {
			const session = await createAgentSession(item.projectId, true);
			if (!session.sessionId) throw new Error("新建会话没有返回会话 ID");
			openSession({
				projectId: item.projectId,
				projectName: item.projectName,
				sessionId: session.sessionId,
			});
		},
		[openSession],
	);

	/**
	 * 角标/入口的统一行为：一律先展开清单让用户看清楚，再由他自己点某一条接管。
	 *
	 * 不做「只有一条就直接跳过去」：用户点角标只是想看看是什么事，一下就把他
	 * 从当前会话切走太突兀——他得先看到内容，才谈得上决定处理。
	 */
	const openAttention = useCallback(() => {
		const store = useAgentLayoutStore.getState();
		store.setTab("agent");
		store.setAttentionInboxOpen(true);
	}, []);

	return { items, count, takeover, restart, openAttention, projectNameOf };
};
