import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import useSWR from "swr";
import { getProjects, projectsKey } from "@/domains/projects/api/projects";
import {
	agentProjectPath,
	agentProjectRouteState,
	getRouteProjectId,
} from "@/domains/workspace/lib/workbench-route";
import { useAgentLayoutStore } from "@/lib/stores/agent-layout";

/** 一个可进入的 Agent 会话：项目用来切页签，会话用来落点。 */
export type AgentSessionTarget = {
	projectId?: string | null;
	projectName?: string | null;
	sessionId: string;
};

/**
 * 进入任意项目里的某条会话。
 *
 * 待确认清单、执行中清单、会话历史都只是「同一件事的不同入口」，落点语义必须一致：
 * 切到 agent 页签、落到那条会话、跨项目时记住来处。所以这一层只做导航，
 * 不处理待确认的接管/重新发起等业务分支。
 */
export const useAgentSessionNavigation = () => {
	const navigate = useNavigate();
	const location = useLocation();
	const { data: projectsPayload } = useSWR(projectsKey, () => getProjects());
	const projects = projectsPayload?.projects ?? [];

	const projectNameOf = useCallback(
		(projectId: string) => projects.find((project) => project.id === projectId)?.name?.trim() || "",
		[projects],
	);

	const openSession = useCallback(
		(target: AgentSessionTarget) => {
			const sessionId = target.sessionId.trim();
			if (!sessionId) return;

			const store = useAgentLayoutStore.getState();
			const targetProjectId = (target.projectId ?? "").trim();
			const currentProjectId = getRouteProjectId(location.search)?.trim() || "";

			if (targetProjectId && currentProjectId && currentProjectId !== targetProjectId) {
				store.setAttentionReturnTo({
					projectId: currentProjectId,
					projectName: projectNameOf(currentProjectId) || currentProjectId,
					path: `${location.pathname}${location.search}`,
					targetProjectName:
						target.projectName?.trim() || projectNameOf(targetProjectId) || targetProjectId,
				});
			} else {
				// 同一个项目里换会话不算接管，别留下一个指向自己的返回按钮。
				store.clearAttentionReturnTo();
			}

			store.setAttentionInboxOpen(false);
			store.setTab("agent");
			navigate(
				targetProjectId
					? agentProjectPath(targetProjectId, { agentSessionId: sessionId })
					: `/agent?agentSessionId=${encodeURIComponent(sessionId)}`,
				{ state: agentProjectRouteState("agent") },
			);
		},
		[location.pathname, location.search, navigate, projectNameOf],
	);

	return { openSession, projectNameOf };
};
