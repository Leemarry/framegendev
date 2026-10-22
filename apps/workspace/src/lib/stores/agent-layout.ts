import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { immer } from "zustand/middleware/immer";

export type AgentLayoutMode = "panel" | "fullscreen";
export type AgentLayoutTab = "document" | "agent";

/**
 * 从待确认中心接管到别的项目之前的落点。
 *
 * 用户点「去处理」会切到那个项目的会话去确认，确认完得能一键回到自己原来的
 * 位置。这里存的是原样路径（含查询串），回来时直接跳回去，不猜路由。
 */
export interface AgentAttentionReturnPoint {
	projectId: string;
	projectName: string;
	sessionId?: string;
	path: string;
	/** 被接管那个项目的名字，横幅要显示「正在处理谁的任务」。 */
	targetProjectName?: string;
}

interface AgentLayoutState {
	dockGeometry: { width: number; height: number; x: number; y: number };
	setDockGeometry: (geometry: AgentLayoutState["dockGeometry"]) => void;
	mode: AgentLayoutMode;
	tab: AgentLayoutTab;
	setMode: (mode: AgentLayoutMode) => void;
	setTab: (tab: AgentLayoutTab) => void;
	enterFullscreen: (tab?: AgentLayoutTab) => void;
	exitFullscreen: () => void;
	/**
	 * 聊天框顶部的待确认条是否展开。
	 *
	 * 刻意不持久化：它是一次性的查看动作，刷新后应该回到工作状态。
	 */
	attentionInboxOpen: boolean;
	setAttentionInboxOpen: (open: boolean) => void;
	/**
	 * 接管前的落点，非空表示「当前是为了处理待确认才过来的」。
	 *
	 * 与待确认条的展开状态相反，这个要持久化：刷新页面时如果丢了它，用户就被
	 * 困在别人的项目里，找不到回自己项目的路。
	 */
	attentionReturnTo: AgentAttentionReturnPoint | null;
	setAttentionReturnTo: (point: AgentAttentionReturnPoint | null) => void;
	clearAttentionReturnTo: () => void;
}

const agentLayoutStoreKey = "agent-layout.v1";

const normalizeAgentLayoutMode = (value: unknown): AgentLayoutMode =>
	value === "fullscreen" ? value : "fullscreen";

const normalizeAgentLayoutTab = (value: unknown): AgentLayoutTab =>
	value === "document" || value === "agent" ? value : "agent";

/** 持久化数据可能是旧版本或被人改过，字段不全就当没有落点。 */
const normalizeAttentionReturnPoint = (value: unknown): AgentAttentionReturnPoint | null => {
	if (!value || typeof value !== "object") return null;
	const point = value as Partial<AgentAttentionReturnPoint>;
	if (typeof point.projectId !== "string" || !point.projectId.trim()) return null;
	if (typeof point.path !== "string" || !point.path.trim()) return null;
	return {
		projectId: point.projectId,
		projectName: typeof point.projectName === "string" ? point.projectName : point.projectId,
		sessionId: typeof point.sessionId === "string" ? point.sessionId : undefined,
		path: point.path,
		targetProjectName:
			typeof point.targetProjectName === "string" ? point.targetProjectName : undefined,
	};
};

export const useAgentLayoutStore = create<AgentLayoutState>()(
	persist(
		immer((set) => ({
			mode: "fullscreen",
			tab: "document",
			dockGeometry: { width: 900, height: 640, x: 0, y: 0 },
			setDockGeometry: (geometry) =>
				set((state) => {
					state.dockGeometry = geometry;
				}),
			setMode: (mode) =>
				set((state) => {
					const nextMode = mode === "fullscreen" ? mode : "fullscreen";
					state.mode = nextMode;
				}),
			setTab: (tab) =>
				set((state) => {
					state.tab = tab;
				}),
			enterFullscreen: (tab = "agent") =>
				set((state) => {
					state.mode = "fullscreen";
					state.tab = tab;
				}),
			exitFullscreen: () =>
				set((state) => {
					state.mode = "fullscreen";
					state.tab = "document";
				}),
			attentionInboxOpen: false,
			setAttentionInboxOpen: (open) =>
				set((state) => {
					state.attentionInboxOpen = open;
				}),
			attentionReturnTo: null,
			setAttentionReturnTo: (point) =>
				set((state) => {
					state.attentionReturnTo = point;
				}),
			clearAttentionReturnTo: () =>
				set((state) => {
					state.attentionReturnTo = null;
				}),
		})),
		{
			name: agentLayoutStoreKey,
			storage: createJSONStorage(() => localStorage),
			version: 1,
			partialize: (state) => ({
				mode: state.mode,
				tab: state.tab,
				dockGeometry: state.dockGeometry,
				attentionReturnTo: state.attentionReturnTo,
			}),
			merge: (persisted, current) => {
				const state =
					(persisted as
						| Partial<Pick<AgentLayoutState, "mode" | "tab" | "dockGeometry" | "attentionReturnTo">>
						| undefined) ?? {};
				return {
					...current,
					mode: normalizeAgentLayoutMode(state.mode),
					tab: normalizeAgentLayoutTab(state.tab),
					// 待确认条的展开状态不进持久化，read 回来一律收着。
					attentionInboxOpen: false,
					attentionReturnTo: normalizeAttentionReturnPoint(state.attentionReturnTo),
					dockGeometry:
						state.dockGeometry &&
						[
							state.dockGeometry.width,
							state.dockGeometry.height,
							state.dockGeometry.x,
							state.dockGeometry.y,
						].every(Number.isFinite)
							? state.dockGeometry
							: current.dockGeometry,
				};
			},
		},
	),
);
