import { Check, ChevronDown } from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import { useSWRConfig } from "swr";
import { generationModelsKey, localTextAgentsKey } from "@/domains/generation/api/generation";
import {
	GenerationBrandMark,
	generationFamilyBrand,
	generationProviderBrand,
} from "@/domains/generation/components/GenerationBrandMark";
import {
	providerTypeLabel,
	providerTypeOf,
} from "@/domains/generation/hooks/useGenerationWorkspace.helpers";
import type { PromptOptimizeModelOption } from "@/domains/generation/hooks/usePromptOptimize";
import { useLocalTextAgents } from "@/domains/generation/hooks/useLocalTextAgents";
import {
	lastUsedCodexModelId,
	rememberLastUsedModelRouteId,
} from "@/domains/generation/lib/last-used-model";
import { Button } from "@/shared/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { cn } from "@/shared/lib/utils";
import { displayGenerationLabelWithoutAlias } from "./generationDisplayLabels";

const providerGroupKey = (option: PromptOptimizeModelOption) => option.route.provider;

// 「优化模型」的两栏选择器：左边供应商，右边该供应商下的文本模型。
//
// 为什么不复用 GenerationModelRoutePicker：后者的左栏是 version（一个模型一个版本），
// 右栏是同一模型的多个 route。优化模型要的是「供应商 → 模型」两级，还要塞一个
// 「当前 Agent」入口，形态不同。
//
// 分组键必须是 route.provider 而不是任何显示名：同一个模型可能同时由官方和多家
// 中转提供（比如 deepseek-v4-flash 和 deepseek-v4.1-flash 都叫 deepseek），只有
// provider id 能唯一区分，用户才能看出自己选的是官方直连还是第三方中转。
export const PromptOptimizeModelPicker: React.FC<{
	className?: string;
	codexAvailable?: boolean;
	disabled?: boolean;
	onSelectCodex?: () => void;
	onSelectRoute: (routeId: string) => void;
	options: readonly PromptOptimizeModelOption[];
	rememberSelection?: boolean;
	selectedOption: PromptOptimizeModelOption | null;
}> = ({
	className,
	codexAvailable = false,
	disabled = false,
	onSelectCodex,
	onSelectRoute,
	options,
	rememberSelection = true,
	selectedOption,
}) => {
	const [open, setOpen] = useState(false);
	const { mutate } = useSWRConfig();
	const {
		isLoading: agentsLoading,
		error: agentsError,
		refresh: refreshAgents,
	} = useLocalTextAgents();

	// 按供应商分组，保持目录里的原始顺序：上次用过的排在前面。
	const groups = useMemo(() => {
		const byProvider = new Map<string, PromptOptimizeModelOption[]>();
		for (const option of options) {
			const key = providerGroupKey(option);
			const existing = byProvider.get(key);
			if (existing) {
				existing.push(option);
				continue;
			}
			byProvider.set(key, [option]);
		}
		return [...byProvider.entries()];
	}, [options]);

	const selectedProviderKey = selectedOption ? providerGroupKey(selectedOption) : null;
	const [activeProvider, setActiveProvider] = useState<string>(
		selectedProviderKey ?? groups[0]?.[0] ?? "",
	);
	// 打开时把左栏定位到当前选中项所属的供应商，而不是永远从第一项开始。
	const resolvedActive =
		groups.find(([provider]) => provider === activeProvider)?.[0] ??
		groups.find(([provider]) => provider === selectedProviderKey)?.[0] ??
		groups[0]?.[0];
	const activeOptions = groups.find(([provider]) => provider === resolvedActive)?.[1] ?? [];
	// 右栏标题带上供应商名：多个中转的模型往往同名（都叫 deepseek-v4.1-flash），
	// 只换高亮、只换一行同名模型，用户会以为「点了没反应」。
	const activeProviderName = (activeOptions[0]?.providerName ?? "").trim();

	// 点左栏只换右栏：选中仍然要点右栏里的模型，浮层也只有点模型或点外面才关。
	const chooseProvider = (provider: string) => setActiveProvider(provider);

	const codexSelected = codexAvailable && !selectedOption;

	const triggerLabel = selectedOption
		? `${displayGenerationLabelWithoutAlias(selectedOption.version.label)} · ${selectedOption.providerName}`
		: codexSelected
			? "Codex · 当前登录账户"
			: "无可用文本模型";

	return (
		<Popover
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				// 打开就对齐一次：DSH 里刚改过的中转，不用重进设置也能选到。
				if (next) {
					void mutate(generationModelsKey);
					void mutate(localTextAgentsKey);
				}
			}}
		>
			<PopoverTrigger asChild>
				<Button
					type="button"
					variant="outline"
					size="sm"
					aria-label="优化模型"
					disabled={disabled}
					className={cn(
						"h-[var(--generation-control-height)] w-auto max-w-72 justify-start gap-1.5 rounded-[var(--generation-control-radius)] border-0 bg-muted px-[var(--generation-control-padding-x)] text-2xs font-semibold text-foreground shadow-none hover:bg-ide-list-hover",
						open && "bg-ide-list-active text-ide-list-active-foreground",
						className,
					)}
				>
					<GenerationBrandMark
						brand={
							selectedOption
								? generationFamilyBrand(selectedOption.family)
								: codexSelected
									? "openai"
									: generationProviderBrand("")
						}
						className="size-4 shrink-0 text-[0.5rem]"
					/>
					<span className="min-w-0 truncate">{triggerLabel}</span>
					<ChevronDown className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
				</Button>
			</PopoverTrigger>
			<PopoverContent
				side="top"
				align="start"
				aria-label="优化模型供应商和模型"
				className="grid h-[min(22rem,calc(100vh_-_2rem))] w-[min(32rem,calc(100vw_-_2rem))] grid-cols-[minmax(10rem,1fr)_minmax(11rem,1.1fr)] overflow-hidden rounded-[var(--radius-scale-sm)] border-border bg-popover p-0 text-popover-foreground shadow-xl"
			>
				<section className="flex min-h-0 min-w-0 flex-col border-r border-border p-1.5">
					<p className="mb-1 px-1 text-2xs font-semibold text-muted-foreground">提供商</p>
					{agentsLoading ? (
						<p role="status" className="px-1 py-1 text-2xs text-muted-foreground">
							检测本机 Agent…
						</p>
					) : null}
					{agentsError ? (
						<button
							type="button"
							className="px-1 py-1 text-left text-2xs text-destructive"
							onClick={() => void refreshAgents()}
						>
							本机 Agent 检测失败，点击重试
						</button>
					) : null}
					<div className="min-h-0 flex-1 overflow-y-auto pr-1">
						{codexAvailable ? (
							<button
								type="button"
								className={cn(
									"mb-0.5 flex w-full min-w-0 items-center gap-1.5 rounded-sm px-1.5 py-1 text-left text-2xs font-semibold transition-colors",
									codexSelected
										? "bg-ide-list-active text-ide-list-active-foreground"
										: "hover:bg-card",
								)}
								onClick={() => {
									if (rememberSelection)
										rememberLastUsedModelRouteId("prompt-optimize", lastUsedCodexModelId);
									onSelectCodex?.();
									setOpen(false);
								}}
							>
								<GenerationBrandMark brand="openai" className="size-3.5 shrink-0 text-[0.45rem]" />
								<span className="min-w-0 flex-1 truncate">Codex</span>
								{codexSelected ? <Check className="size-3.5 shrink-0 text-primary" /> : null}
							</button>
						) : null}
						{groups.map(([provider, providerOptions]) => {
							const selected = provider === selectedProviderKey;
							// 高亮跟着「正在看哪一家」，对勾跟着「当前选的是哪一家」：
							// 预览别家时两者会分开，用户能看出还没生效。
							const active = provider === resolvedActive;
							const first = providerOptions[0];
							const typeLabel = providerTypeLabel(
								first.providerType ?? providerTypeOf(provider),
							).trim();
							return (
								<button
									key={provider}
									type="button"
									title={typeLabel ? `${first.providerName} · ${typeLabel}` : first.providerName}
									aria-current={selected ? "true" : undefined}
									className={cn(
										"flex w-full min-w-0 items-center gap-1.5 rounded-sm px-1.5 py-1 text-left text-2xs font-semibold transition-colors",
										active ? "bg-ide-list-active text-ide-list-active-foreground" : "hover:bg-card",
									)}
									onPointerEnter={() => setActiveProvider(provider)}
									onClick={() => chooseProvider(provider)}
								>
									<GenerationBrandMark
										brand={generationProviderBrand(provider)}
										className="size-3.5 shrink-0 text-[0.45rem]"
									/>
									<span className="min-w-0 flex-1 truncate">{first.providerName}</span>
									{typeLabel ? (
										<span className="shrink-0 text-[0.6rem] font-normal text-muted-foreground">
											{typeLabel}
										</span>
									) : null}
									<span className="shrink-0 text-[0.6rem] font-normal text-muted-foreground">
										{providerOptions.length}
									</span>
									{selected ? <Check className="size-3.5 shrink-0 text-primary" /> : null}
								</button>
							);
						})}
					</div>
				</section>
				<section className="flex min-h-0 min-w-0 flex-col p-1.5">
					<p
						className="mb-1 px-1 text-2xs font-semibold text-muted-foreground"
						data-picker-column-model=""
					>
						模型{activeProviderName ? ` · ${activeProviderName}` : ""}
					</p>
					<div className="min-h-0 flex-1 overflow-y-auto pr-1">
						{activeOptions.map((option) => {
							const selected = option.id === selectedOption?.id;
							const label = displayGenerationLabelWithoutAlias(option.version.label);
							return (
								<button
									key={option.id}
									type="button"
									className={cn(
										"flex w-full min-w-0 items-center gap-1.5 rounded-sm px-1.5 py-1 text-left text-2xs font-semibold transition-colors",
										selected
											? "bg-ide-list-active text-ide-list-active-foreground"
											: "hover:bg-card",
									)}
									onClick={() => {
										if (rememberSelection)
											rememberLastUsedModelRouteId("prompt-optimize", option.id);
										onSelectRoute(option.id);
										setOpen(false);
									}}
								>
									<GenerationBrandMark
										brand={generationFamilyBrand(option.family)}
										className="size-3.5 shrink-0 text-[0.45rem]"
									/>
									<span className="min-w-0 flex-1 truncate">{label}</span>
									{selected ? <Check className="size-3.5 shrink-0 text-primary" /> : null}
								</button>
							);
						})}
						{activeOptions.length === 0 ? (
							<p className="px-1 py-2 text-2xs text-muted-foreground">该提供商下没有可用文本模型</p>
						) : null}
					</div>
				</section>
			</PopoverContent>
		</Popover>
	);
};
