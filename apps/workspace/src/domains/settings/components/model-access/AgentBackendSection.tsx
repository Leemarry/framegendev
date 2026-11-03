import { localTextAgentsKey } from "@/domains/generation/api/generation";
import { AlertCircle, Check, Loader2, RefreshCw, Server } from "lucide-react";
import { useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import {
	agentBackendHealthKey,
	agentBackendsKey,
	getAgentBackendHealth,
	getAgentBackends,
	isAgentRuntimeConfigKey,
	setActiveAgentBackend,
} from "@/domains/agent/api/agent";
import { useToast } from "@/hooks/useToast";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils";
import { AgentBackendSetup } from "./AgentBackendSetup";
import { ProviderCardsGrid, ProviderSection } from "./ProviderSection";

/**
 * Agent 后端选择：卡片样式与「会员 CLI 接入」「聚合平台接入」保持一致，
 * 用的是同一套 ProviderSection + 卡片语言，避免这块自成一格。
 * 后端清单全部来自 GET /agent/backends，前端不硬编码，新增后端无需改这里。
 */
export const AgentBackendSection: React.FC = () => {
	const toast = useToast();
	const { mutate: mutateGlobal } = useSWRConfig();
	const { data, error, isLoading, mutate } = useSWR(agentBackendsKey, getAgentBackends);
	const [switchingID, setSwitchingID] = useState<string>();

	const backends = data?.backends ?? [];
	const activeID = data?.activeId ?? "";
	const activeBackend = backends.find((backend) => backend.id === activeID);
	const activeName = activeBackend?.name;

	// 自检：本机 DSH 能跑，项目就应该能用。检查启动器、配置、凭据、模型四项，
	// 不调用模型也不产生费用；切换后端后自动重新检测。
	const {
		data: health,
		error: healthError,
		isLoading: isHealthLoading,
		isValidating: isHealthChecking,
		mutate: recheckHealth,
	} = useSWR(
		activeID ? agentBackendHealthKey(activeID) : null,
		() => getAgentBackendHealth(activeID),
		{ revalidateOnFocus: true, refreshInterval: 60000, shouldRetryOnError: false },
	);

	// 自检通过只说明"后端能跑"，不代表聊天框的「提供商/模型」还是同一份：
	// 那份列表来自 runtime-config，不主动失效就会一直显示上一版供应商。
	// 用户点「重新检测」的真实期望是"按最新的配置再拉一遍"，所以两件事一起做。
	const refreshRuntimeConfig = () => {
		void mutateGlobal(localTextAgentsKey);
		void mutateGlobal(isAgentRuntimeConfigKey, undefined, { revalidate: true });
	};

	const recheck = async () => {
		await Promise.all([mutate(), recheckHealth()]);
		refreshRuntimeConfig();
	};

	const select = async (id: string) => {
		if (id === activeID || switchingID) return;
		setSwitchingID(id);
		try {
			const payload = await setActiveAgentBackend(id);
			await mutate(payload, { revalidate: false });
			refreshRuntimeConfig();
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
		: `选择对话使用的 Agent 运行时，切换后下一轮对话生效${activeName ? `，当前为 ${activeName}` : ""}。`;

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
							disabled={!!error || isSwitching || isActive}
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
										已选择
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

			{activeBackend ? (
				<AgentBackendSetup key={activeID} backend={activeBackend} onChanged={recheck} />
			) : null}
			{isHealthChecking ? (
				<p role="status" className="text-xs text-muted-foreground">
					正在检测，连接状态未知…
				</p>
			) : null}
			{error || healthError ? (
				<div
					role="alert"
					className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/40 px-3 py-2 text-xs text-destructive"
				>
					<span className="min-w-0 flex-1">
						连接状态未知：{String((error || healthError)?.message || "无法连接应用后端")}
					</span>
					<Button variant="ghost" size="sm" onClick={() => void recheck()}>
						重新检测
					</Button>
				</div>
			) : null}
			{!error && !healthError && !isHealthChecking && health && health.state !== "unsupported" ? (
				<div
					data-testid="agent-backend-health"
					className={cn(
						"rounded-lg border px-3 py-2.5",
						health.state === "ok"
							? "border-border bg-card"
							: "border-destructive/40 bg-destructive/5",
					)}
				>
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex min-w-0 items-center gap-2">
							{isHealthChecking ? (
								<Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
							) : health.state === "ok" ? (
								<span className="size-1.5 shrink-0 rounded-full bg-success-foreground" />
							) : (
								<AlertCircle className="size-3.5 shrink-0 text-destructive" />
							)}
							<span
								className={cn(
									"truncate text-xs font-medium",
									health.state === "ok" ? "text-foreground" : "text-destructive",
								)}
							>
								自检：{isHealthLoading ? "检测中…" : health.summary}
							</span>
						</div>
						<Button
							variant="ghost"
							size="sm"
							className="h-7 gap-1 px-2 text-xs"
							disabled={isHealthChecking}
							onClick={() => void recheck()}
						>
							<RefreshCw className={cn("size-3", isHealthChecking && "animate-spin")} />
							重新检测
						</Button>
					</div>

					{health.checks?.length ? (
						<ul className="mt-2 space-y-1.5">
							{(health.checks ?? []).map((check) => (
								<li
									key={check.name}
									className="break-all text-[11px] leading-5 text-muted-foreground"
								>
									<span className="font-medium">{check.name}：</span>
									{check.detail}
									{check.hint ? <span className="block">→ {check.hint}</span> : null}
								</li>
							))}
						</ul>
					) : null}
				</div>
			) : null}
		</ProviderSection>
	);
};
