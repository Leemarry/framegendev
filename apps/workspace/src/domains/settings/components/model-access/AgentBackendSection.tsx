import { Check, Loader2, Server } from "lucide-react";
import { useState } from "react";
import useSWR from "swr";
import {
	agentBackendsKey,
	getAgentBackends,
	setActiveAgentBackend,
} from "@/domains/agent/api/agent";
import { useToast } from "@/hooks/useToast";
import { cn } from "@/shared/lib/utils";
import { ProviderCardsGrid, ProviderSection } from "./ProviderSection";

/**
 * Agent 后端选择：卡片样式与「会员 CLI 接入」「聚合平台接入」保持一致，
 * 用的是同一套 ProviderSection + 卡片语言，避免这块自成一格。
 * 后端清单全部来自 GET /agent/backends，前端不硬编码，新增后端无需改这里。
 */
export const AgentBackendSection: React.FC = () => {
	const toast = useToast();
	const { data, error, isLoading, mutate } = useSWR(agentBackendsKey, getAgentBackends);
	const [switchingID, setSwitchingID] = useState<string>();

	const backends = data?.backends ?? [];
	const activeID = data?.activeId ?? "";
	const activeName = backends.find((backend) => backend.id === activeID)?.name;

	const select = async (id: string) => {
		if (id === activeID || switchingID) return;
		setSwitchingID(id);
		try {
			const payload = await setActiveAgentBackend(id);
			await mutate(payload, { revalidate: false });
			const label = payload.backends.find((backend) => backend.id === payload.activeId)?.name ?? id;
			toast.success("已切换 Agent 后端", { description: label });
		} catch (selectError) {
			toast.error("切换失败", {
				description: selectError instanceof Error ? selectError.message : String(selectError),
			});
		} finally {
			setSwitchingID(undefined);
		}
	};

	const description = error
		? "读取后端列表失败，请确认本地服务已启动。"
		: `选择对话使用的 Agent 运行时，切换后新会话生效${activeName ? `，当前为 ${activeName}` : ""}。`;

	return (
		<ProviderSection testid="agent-backend-section" title="Agent 后端" description={description}>
			{isLoading && backends.length === 0 ? (
				<div className="flex items-center gap-2 text-xs text-muted-foreground">
					<Loader2 className="size-3.5 animate-spin" />
					正在读取后端列表…
				</div>
			) : null}

			<ProviderCardsGrid>
				{backends.map((backend) => {
					const isActive = backend.id === activeID;
					const isSwitching = switchingID === backend.id;
					return (
						<button
							key={backend.id}
							type="button"
							data-testid={`agent-backend-option-${backend.id}`}
							aria-pressed={isActive}
							disabled={isSwitching || isActive}
							title={backend.command}
							onClick={() => void select(backend.id)}
							className={cn(
								"flex min-h-40 min-w-0 flex-col rounded-lg border bg-card p-4 text-left transition-colors",
								"focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
								isActive
									? "border-primary"
									: "border-border hover:border-primary/30 hover:bg-ide-list-hover",
								isSwitching && "opacity-70",
							)}
						>
							<div className="flex items-start justify-between gap-2">
								<div className="flex min-w-0 items-center gap-2">
									<span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-background text-muted-foreground">
										<Server className="size-4" />
									</span>
									<h3 className="truncate text-sm font-semibold text-foreground">{backend.name}</h3>
								</div>
								{isSwitching ? (
									<Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
								) : isActive ? (
									<span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
										<Check className="size-3" />
										使用中
									</span>
								) : null}
							</div>

							<p className="mt-2 line-clamp-3 min-h-12 text-xs leading-5 text-muted-foreground">
								{backend.description ?? ""}
							</p>

							<div className="mt-auto flex items-center justify-between gap-2 pt-2">
								<code className="min-w-0 truncate text-[11px] text-muted-foreground">
									{backend.command}
								</code>
								{isActive ? null : (
									<span className="shrink-0 text-xs font-medium text-primary">切换</span>
								)}
							</div>
						</button>
					);
				})}
			</ProviderCardsGrid>
		</ProviderSection>
	);
};
