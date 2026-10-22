import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import useSWR from "swr";
import type { AgentAttentionItem } from "@/api/types/agent";
import { useAgentAttention } from "@/domains/agent/lib/useAgentAttention";
import { getProjects, projectsKey } from "@/domains/projects/api/projects";
import { agentProjectPath, agentProjectRouteState } from "@/domains/workspace/lib/workbench-route";
import { getRouteProjectId } from "@/domains/workspace/lib/workbench-route";
import { useAgentLayoutStore } from "@/lib/stores/agent-layout";

/**
 * 待确认的处理入口：把聊天框就地切到那条会话上。
 *
 * 不跳项目首页、不弹右侧抽屉、不代用户提交——用户点完就停在待确认那条会话里，
 * 确认动作由那条会话原生的确认卡完成（服务端对 route/参数/session 校验
 * fail-closed，选项也只活在宿主会话内存里，绕不过去）。
 *
 * 记住来处是这个体验的前提：确认完要能一键回去，刷新也不能把人困在别人项目里。
 */
export const useAttentionTakeover = () => {
	const navigate = useNavigate();
	const location = useLocation();
	const { items, count } = useAgentAttention();
	const { data: projectsPayload } = useSWR(projectsKey, () => getProjects());

	const projectNameOf = useCallback(
		(projectId: string) =>
			projectsPayload?.projects.find((project) => project.id === projectId)?.name?.trim() || "",
		[projectsPayload],
	);

	const takeover = useCallback(
		(item: AgentAttentionItem) => {
			const store = useAgentLayoutStore.getState();
			const currentProjectId = getRouteProjectId(location.search)?.trim() || "";
			if (currentProjectId && currentProjectId !== item.projectId) {
				store.setAttentionReturnTo({
					projectId: currentProjectId,
					projectName: projectNameOf(currentProjectId) || currentProjectId,
					path: `${location.pathname}${location.search}`,
					targetProjectName: item.projectName,
				});
			} else {
				// 同一个项目里换会话不算接管，别留下一个指向自己的返回按钮。
				store.clearAttentionReturnTo();
			}
			store.setAttentionInboxOpen(false);
			store.setTab("agent");
			navigate(agentProjectPath(item.projectId, { agentSessionId: item.sessionId }), {
				state: agentProjectRouteState("agent"),
			});
		},
		[location.pathname, location.search, navigate, projectNameOf],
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

	return { items, count, takeover, openAttention, projectNameOf };
};
