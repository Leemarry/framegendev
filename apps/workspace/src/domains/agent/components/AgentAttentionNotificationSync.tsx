import type React from "react";
import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import useSWR from "swr";
import type { AgentAttentionItem } from "@/api/types/agent";
import { showAgentAttentionSystemNotification } from "@/domains/agent/lib/permission-notifications";
import { useAgentAttention } from "@/domains/agent/lib/useAgentAttention";
import { getProjects, projectsKey } from "@/domains/projects/api/projects";
import {
	agentProjectPath,
	agentProjectRouteState,
	getRouteProjectId,
} from "@/domains/workspace/lib/workbench-route";
import { useToast } from "@/hooks/useToast";
import { useAgentLayoutStore } from "@/lib/stores/agent-layout";

/**
 * 别的项目在等你时，主动告诉你。
 *
 * 只有角标是不够的：角标挂在 Drami 面板上，用户没打开面板就等于没有提醒——
 * 这正是「我在另一个项目，一直不知道」的真实原因。所以这里对**不属于当前项目**
 * 的待确认事项发系统通知（桌面壳原生通知 / 浏览器 Notification），拿不到通知
 * 权限就退回应用内 toast，保证「至少有一次可见的提示」。
 *
 * 当前项目自己的事项不发：那本该由会话里的确认卡片提醒，重复打扰只会让人关掉
 * 整个提醒机制。
 *
 * 点通知直接落到那条待确认的会话上（和角标、待确认条一条路径），不再让用户先去
 * 抽屉里再点一次。草稿按会话隔离已经落盘，切走不会丢。
 */
export const AgentAttentionNotificationSync: React.FC = () => {
	const { items } = useAgentAttention();
	const toast = useToast();
	const location = useLocation();
	const navigate = useNavigate();
	const { data: projectsPayload } = useSWR(projectsKey, () => getProjects());
	const currentProjectId = getRouteProjectId(location.search) ?? "";
	const notifiedIds = useRef(new Set<string>());
	const projectsRef = useRef(projectsPayload);
	projectsRef.current = projectsPayload;

	useEffect(() => {
		const pendingIds = new Set(items.map((item) => item.id.trim()));
		// 事项已经处理掉就把记录放掉，下次同样 id 再出现时仍然能提醒。
		// 先收集再删，避免边遍历边改集合。
		const stale: string[] = [];
		notifiedIds.current.forEach((id) => {
			if (!pendingIds.has(id)) stale.push(id);
		});
		for (const id of stale) notifiedIds.current.delete(id);

		const openItem = (item: AgentAttentionItem) => {
			const store = useAgentLayoutStore.getState();
			store.setAttentionReturnTo({
				projectId: currentProjectId,
				projectName:
					projectsRef.current?.projects
						.find((project) => project.id === currentProjectId)
						?.name?.trim() || currentProjectId,
				path: `${location.pathname}${location.search}`,
				targetProjectName: item.projectName,
			});
			store.setAttentionInboxOpen(false);
			store.setTab("agent");
			navigate(agentProjectPath(item.projectId, { agentSessionId: item.sessionId }), {
				state: agentProjectRouteState("agent"),
			});
		};

		for (const item of items) {
			const id = item.id.trim();
			if (!id || notifiedIds.current.has(id)) continue;
			if (item.projectId === currentProjectId) continue;
			notifiedIds.current.add(id);

			void showAgentAttentionSystemNotification(item, () => openItem(item)).then((result) => {
				if (result === "shown") return;
				toast.warning(`${item.projectName} 有事项等你确认`, {
					description: item.title || "有一个确认在等你，处理前不会自动继续。",
					key: `agent-attention-${id}`,
					duration: 0,
					onClick: () => openItem(item),
				});
			});
		}
	}, [currentProjectId, items, location.pathname, location.search, navigate, toast]);

	return null;
};
