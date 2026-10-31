import { Check, ChevronDown, Search } from "lucide-react";
import { useMemo, useState } from "react";
import useSWR from "swr";
import {
	type GenerationKind,
	type GenerationModelsResponse,
	type GenerationParam,
	type GenerationRoute,
	generationModelsKey,
	getGenerationModels,
} from "@/domains/generation/api/generation";
import {
	GenerationBrandMark,
	generationModelBrand,
	generationProviderBrand,
} from "@/domains/generation/components/GenerationBrandMark";
import { displayGenerationLabelWithoutAlias } from "@/domains/generation/components/generationDisplayLabels";
import { providerLabel } from "@/domains/generation/hooks/generationFormatters";
import { rememberLastUsedModelRouteId } from "@/domains/generation/lib/last-used-model";
import { Input } from "@/shared/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { cn } from "@/shared/lib/utils";

/**
 * 一个可选的生成模型。
 *
 * 画布节点只存 `config.modelId`，它既可能是路由 id，也可能是旧的模型 id，
 * 所以这里把「路由」和「模型」两种来源归一成同一份选项，调用方不必自己判分支
 * （对照官方 `groupNodeModels`：节点只关心选到了谁）。
 */
export interface GenerationModelOption {
	id: string;
	label: string;
	/** 供应方显示名，用于分组标题。 */
	provider: string;
	/** 置灰原因；有值即不可选。 */
	unavailableReason?: string;
	params: GenerationParam[];
	supportsReferenceUrls: boolean;
	/** 旧模型记录没有路由能力字段，按不支持参考处理。 */
	route?: GenerationRoute;
}

/** 某个生成种类在该目录下的全部模型选项，按供应方分组后返回。 */
export function generationModelOptions(
	catalog: GenerationModelsResponse | undefined,
	kind: GenerationKind,
): GenerationModelOption[] {
	if (!catalog) return [];
	const routes = catalog.routes.filter((route) => route.kind === kind);
	if (routes.length) {
		return routes.map((route) => ({
			id: route.id,
			label: displayGenerationLabelWithoutAlias(route.label),
			provider: providerLabel(route.provider),
			unavailableReason:
				route.status !== "available"
					? (route.statusReason ?? "该模型当前不可用")
					: route.configured === false
						? "尚未配置凭据"
						: undefined,
			params: route.params,
			supportsReferenceUrls: route.supportsReferenceUrls,
			route,
		}));
	}
	return (catalog.models ?? [])
		.filter((model) => model.kind === kind)
		.map((model) => ({
			id: model.id,
			label: displayGenerationLabelWithoutAlias(model.label),
			provider: providerLabel(model.provider),
			unavailableReason:
				"configured" in model && model.configured === false ? "尚未配置凭据" : undefined,
			params: model.params,
			supportsReferenceUrls: model.supportsReferenceUrls,
		}));
}

/** 按供应方分组，保持目录里的原始顺序。 */
export function groupGenerationModelOptions(options: GenerationModelOption[]) {
	const groups: Array<{ provider: string; options: GenerationModelOption[] }> = [];
	for (const option of options) {
		const current = groups.at(-1);
		if (current?.provider === option.provider) current.options.push(option);
		else groups.push({ provider: option.provider, options: [option] });
	}
	return groups;
}

/**
 * 画布节点与属性面板共用的模型选择器。
 *
 * 对齐官方 `el-select` 的形态：分组（按供应方）、可搜索、带品牌图标。
 * 之前 `WorkflowNodeSettings` 用原生 select，样式和别处不一致，
 * 这里收敛成唯一实现，新增用法不要再写一遍。
 */
export function GenerationModelSelect({
	kind,
	value,
	onChange,
	disabled,
	ariaLabel = "生成模型",
	className,
	emptyText,
}: {
	kind: GenerationKind;
	value?: string;
	onChange: (option: GenerationModelOption) => void;
	disabled?: boolean;
	ariaLabel?: string;
	className?: string;
	emptyText?: string;
}) {
	const catalog = useSWR(generationModelsKey, getGenerationModels);
	const options = useMemo(() => generationModelOptions(catalog.data, kind), [catalog.data, kind]);
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const selected = options.find((option) => option.id === value);
	const groups = useMemo(() => {
		const keyword = query.trim().toLowerCase();
		const filtered = keyword
			? options.filter(
					(option) =>
						option.label.toLowerCase().includes(keyword) ||
						option.provider.toLowerCase().includes(keyword),
				)
			: options;
		return groupGenerationModelOptions(filtered);
	}, [options, query]);

	const placeholder = catalog.isLoading
		? "加载模型…"
		: options.length
			? "选择生成模型"
			: (emptyText ?? `请先在设置中添加${kindLabelOf(kind)}模型`);

	return (
		<Popover
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				if (!next) setQuery("");
				// 打开就对齐一次：DSH 里刚换过的中转不用重进页面也能选到。
				else void catalog.mutate();
			}}
		>
			<PopoverTrigger asChild>
				<button
					type="button"
					aria-label={ariaLabel}
					disabled={disabled}
					className={cn(
						"nodrag inline-flex min-w-0 max-w-48 items-center gap-1.5 truncate rounded-md px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-ide-list-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
						open && "bg-ide-list-active text-ide-list-active-foreground",
						className,
					)}
				>
					<GenerationBrandStackOf option={selected} />
					<span className="min-w-0 truncate">{selected?.label ?? placeholder}</span>
					<ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
				</button>
			</PopoverTrigger>
			<PopoverContent
				side="top"
				align="start"
				aria-label={ariaLabel}
				className="w-[260px] gap-0 overflow-hidden rounded-lg border-border bg-popover p-0 text-popover-foreground shadow-xl"
				onPointerDown={(event) => event.stopPropagation()}
				onWheel={(event) => event.stopPropagation()}
			>
				<div className="relative border-b border-border p-2">
					<Search
						className="pointer-events-none absolute left-4 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
						aria-hidden="true"
					/>
					<Input
						autoFocus
						value={query}
						aria-label="搜索模型"
						placeholder="搜索模型"
						className="h-8 pl-7 text-xs"
						onChange={(event) => setQuery(event.target.value)}
						onKeyDown={(event) => event.stopPropagation()}
					/>
				</div>
				<div
					role="listbox"
					aria-label={`${ariaLabel}候选`}
					className="max-h-64 overflow-y-auto p-1"
				>
					{groups.map((group) => (
						<div key={group.provider}>
							<p className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
								{group.provider}
							</p>
							{group.options.map((option) => {
								const active = option.id === value;
								return (
									<button
										key={option.id}
										type="button"
										role="option"
										aria-selected={active}
										aria-label={option.label}
										disabled={Boolean(option.unavailableReason)}
										title={option.unavailableReason}
										className={cn(
											"flex w-full min-w-0 items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
											active
												? "bg-ide-list-active text-ide-list-active-foreground"
												: "text-foreground hover:bg-muted",
											option.unavailableReason && "cursor-not-allowed opacity-50",
										)}
										onClick={() => {
											rememberLastUsedModelRouteId(kind, option.id);
											onChange(option);
											setOpen(false);
										}}
									>
										<GenerationBrandStackOf option={option} />
										<span className="min-w-0 flex-1 truncate">{option.label}</span>
										{active ? (
											<Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
										) : null}
									</button>
								);
							})}
						</div>
					))}
					{!groups.length && (
						<p className="px-2 py-3 text-xs text-muted-foreground">
							{catalog.isLoading ? "正在加载模型目录…" : placeholder}
						</p>
					)}
				</div>
				{catalog.error ? (
					<p
						role="alert"
						className="border-t border-border px-2 py-1.5 text-[11px] text-error-foreground"
					>
						模型目录加载失败
					</p>
				) : null}
			</PopoverContent>
		</Popover>
	);
}

/** 触发器和选项共用的品牌图标：模型图标 + 供应方图标叠放。 */
const GenerationBrandStackOf = ({ option }: { option?: GenerationModelOption }) => (
	<span className="flex shrink-0 items-center -space-x-1">
		<GenerationBrandMark
			brand={generationModelBrand({ route: option?.route, version: undefined })}
			className="size-4 border-0 bg-transparent p-0 text-[0.45rem] shadow-none ring-1 ring-background"
		/>
		{option ? (
			<GenerationBrandMark
				brand={generationProviderBrand(option.route?.provider ?? "")}
				className="size-4 border-0 bg-transparent p-0 text-[0.45rem] shadow-none ring-1 ring-background"
			/>
		) : null}
	</span>
);

const kindLabelOf = (kind: GenerationKind) =>
	kind === "image" ? "图片" : kind === "video" ? "视频" : kind === "audio" ? "音频" : "文本";

/** 供属性面板复用：按 id 找选项，兼容路由 id 与旧模型 id。 */
export const findGenerationModelOption = (
	options: readonly GenerationModelOption[],
	value?: string,
): GenerationModelOption | undefined =>
	value ? options.find((option) => option.id === value) : undefined;
