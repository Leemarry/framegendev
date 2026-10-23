import { BellRing, ChevronDown, ChevronUp, CircleAlert, RefreshCw } from "lucide-react";
import type React from "react";
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import type { AgentAttentionItem } from "@/api/types/agent";
import {
	attentionKindHints,
	attentionKindLabels,
	attentionSessionNotice,
	formatAttentionAge,
	groupAttentionByProject,
} from "@/domains/agent/lib/attention";
import { useAttentionTakeover } from "@/domains/agent/lib/useAttentionTakeover";
import { useAgentAttention } from "@/domains/agent/lib/useAgentAttention";
import { useAgentLayoutStore } from "@/lib/stores/agent-layout";
import { cn } from "@/shared/lib/utils";

const kindDot: Record<AgentAttentionItem["kind"], string> = {
	generation_plan: "bg-warning-foreground",
	selection: "bg-warning-foreground",
	permission_request: "bg-info-foreground",
	document_tool_approval: "bg-info-foreground",
};

/**
 * 聊天框顶部的待确认条。
 *
 * 取代原来的右侧抽屉：抽屉要用户把视线挪到屏幕边上，再回到聊天框确认，来回两趟。
 * 待确认本来就在聊天框里办，所以入口和内容都放在聊天框上方——
 * 单条时点角标直接切过去（`useAttentionTakeover`），多条时在这里就地展开挑选。
 */
export const AgentAttentionInbox: React.FC = () => {
	const open = useAgentLayoutStore((state) => state.attentionInboxOpen);
	const setOpen = useAgentLayoutStore((state) => state.setAttentionInboxOpen);
	const returnTo = useAgentLayoutStore((state) => state.attentionReturnTo);
	const clearReturnTo = useAgentLayoutStore((state) => state.clearAttentionReturnTo);
	const { items, takeover, restart, projectNameOf } = useAttentionTakeover();
	const { error, isLoading, refresh } = useAgentAttention();
	const navigate = useNavigate();
	const surfaceRef = useRef<HTMLDivElement>(null);

	// 展开的是浮层，不是把聊天内容挤下去。既然是浮层，就得能点外面收起来，
	// 否则它会一直盖着对话。
	useEffect(() => {
		if (!open) return;
		const closeOnOutsidePointer = (event: PointerEvent) => {
			const target = event.target;
			if (!(target instanceof Node)) return;
			if (surfaceRef.current?.contains(target)) return;
			setOpen(false);
		};
		document.addEventListener("pointerdown", closeOnOutsidePointer);
		return () => document.removeEventListener("pointerdown", closeOnOutsidePointer);
	}, [open, setOpen]);

	const groups = groupAttentionByProject(items);
	// 返回按钮上的项目名优先用最新名字，拿不到才退回落点里存的那份。
	const returnProjectName = returnTo
		? projectNameOf(returnTo.projectId) || returnTo.projectName
		: "";

	const goBack = () => {
		if (!returnTo) return;
		clearReturnTo();
		navigate(returnTo.path);
	};

	// 点汇总条只展开清单，绝不直接切走；接管由用户在清单里点具体某条触发。
	const toggle = () => setOpen(!open);

	if (items.length === 0 && !returnTo && !error) return null;

	return (
		<div
			className="relative shrink-0 border-b border-warning-border bg-warning-surface"
			ref={surfaceRef}
		>
			{returnTo ? (
				<div className="flex items-center gap-2 border-b border-warning-border/60 px-3 py-1.5 text-[11px] text-warning-foreground">
					<BellRing className="size-3.5 shrink-0" />
					<span className="min-w-0 flex-1 truncate">
						正在处理{" "}
						<strong className="font-medium">{returnTo.targetProjectName || "其他项目"}</strong>{" "}
						的待确认任务
					</span>
					<button
						type="button"
						onClick={goBack}
						className="shrink-0 rounded-sm border border-warning-border px-1.5 py-0.5 text-[11px] font-medium transition-colors hover:bg-warning-surface-hover"
					>
						返回 {returnProjectName}
					</button>
				</div>
			) : null}

			<div className="flex items-center gap-2 px-3 py-1.5">
				<button
					type="button"
					onClick={toggle}
					className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[11px] font-medium text-warning-foreground"
				>
					<CircleAlert className="size-3.5 shrink-0" />
					<span className="truncate">
						{items.length > 0 ? `${items.length} 项待确认` : "待确认列表读取失败"}
					</span>
					{items.length > 0 ? (
						open ? (
							<ChevronUp className="size-3 shrink-0" />
						) : (
							<ChevronDown className="size-3 shrink-0" />
						)
					) : null}
				</button>
				{error && items.length === 0 ? (
					<button
						type="button"
						onClick={() => void refresh()}
						className="shrink-0 rounded-sm border border-error-border px-1.5 py-0.5 text-[11px] font-medium text-error-foreground"
					>
						<RefreshCw className="mr-1 inline size-3" />
						重试
					</button>
				) : null}
			</div>

			{open ? (
				<div className="absolute inset-x-0 top-full z-50 max-h-64 overflow-y-auto border-b border-warning-border bg-popover px-3 py-2 text-popover-foreground shadow-lg">
					{isLoading && items.length === 0 ? (
						<p className="py-3 text-center text-[11px] text-muted-foreground">正在读取…</p>
					) : null}
					{groups.map((group) => (
						<div key={group.projectId} className="mb-1.5 last:mb-0">
							<p className="px-0.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
								{group.projectName}
							</p>
							<ul className="space-y-1">
								{group.items.map((item) => (
									<li key={item.id}>
										<AttentionRow
											item={item}
											onOpen={() => {
												if (item.sessionEnded) {
													void restart(item).catch((error) => {
														toast.error("重新发起失败", {
															description: error instanceof Error ? error.message : "请稍后重试",
														});
													});
													return;
												}
												takeover(item);
											}}
										/>
									</li>
								))}
							</ul>
						</div>
					))}
				</div>
			) : null}
		</div>
	);
};

const AttentionRow: React.FC<{ item: AgentAttentionItem; onOpen: () => void }> = ({
	item,
	onOpen,
}) => {
	const age = formatAttentionAge(item.createdAt);
	const sessionNotice = attentionSessionNotice(item);
	const extra = item.kind === "generation_plan" && item.itemCount > 1 ? `${item.itemCount} 项` : "";

	return (
		<button
			type="button"
			onClick={onOpen}
			className={cn(
				"flex w-full items-center gap-2 rounded-sm border border-transparent px-1.5 py-1 text-left transition-colors",
				"hover:border-warning-border hover:bg-warning-surface-hover",
			)}
			title={item.detail || item.title}
		>
			<span className={cn("size-1.5 shrink-0 rounded-full", kindDot[item.kind])} />
			<span className="min-w-0 flex-1">
				<span className="block truncate text-[11px] font-medium text-foreground">{item.title}</span>
				<span className="block truncate text-[10px] text-muted-foreground">
					{[
						attentionKindLabels[item.kind],
						extra,
						age,
						sessionNotice ?? attentionKindHints[item.kind],
					]
						.filter(Boolean)
						.join(" · ")}
				</span>
			</span>
			<span className="shrink-0 text-[11px] font-medium text-warning-foreground">
				{item.sessionEnded ? "重新发起" : sessionNotice ? "去查看" : "去处理"}
			</span>
		</button>
	);
};
