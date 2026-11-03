import {
	AlertTriangle,
	Check,
	ChevronDown,
	Copy,
	ExternalLink,
	Filter,
	ImagePlus,
	LayoutGrid,
	Library,
	Plus,
	RefreshCw,
	Rows3,
	Search,
	Settings2,
	Star,
	Trash2,
	X,
} from "lucide-react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { MaterialLibraryImportDialog } from "@/domains/generation/components/MaterialLibraryImportDialog";
import { getMediaAssets, uploadMediaAsset } from "@/domains/workspace/api/media";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { Textarea } from "@/shared/components/ui/textarea";
import { apiResourceURL } from "@/shared/lib/api-base";
import { dialogContentMotion } from "@/shared/components/ui/dialog-motion";
import { writeClipboardText } from "@/shared/lib/clipboard";
import { errorMessage as formatError } from "@/shared/lib/error-message";
import { cn } from "@/shared/lib/utils";
import { useToast } from "@/hooks/useToast";
import { usePromptLibrary } from "./use-prompt-library";
import type { PromptOriginCounts } from "./use-prompt-library";
import type { PromptLibraryEntry, PromptLibraryFilter, PromptLibraryOriginFilter } from "./types";

export interface PromptLibraryDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onInsert: (prompt: string, entry?: PromptLibraryEntry) => void;
}

/** 竖版=封面在上、网格往下排；横版=缩略图在左、单列往下排。 */
type PromptLibraryLayout = "grid" | "list";

const LAYOUT_STORAGE_KEY = "framegen:prompt-library:layout";

/** 卡片与详情上的来源标签：远程源显示具体源名，其余显示来源类型。 */
const entryOriginLabel = (entry: PromptLibraryEntry): string => {
	if (entry.origin === "custom") return "我的";
	if (entry.origin === "builtin") return "内置示例";
	return entry.sourceName ?? entry.category ?? "远程源";
};

const readStoredLayout = (): PromptLibraryLayout => {
	try {
		return localStorage.getItem(LAYOUT_STORAGE_KEY) === "list" ? "list" : "grid";
	} catch {
		return "grid";
	}
};

export const PromptLibraryDialog: React.FC<PromptLibraryDialogProps> = ({
	open,
	onOpenChange,
	onInsert,
}) => {
	const toast = useToast();
	const library = usePromptLibrary({ enabled: open });
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [showSources, setShowSources] = useState(false);
	const [showAddCustom, setShowAddCustom] = useState(false);
	const [visibleCount, setVisibleCount] = useState(60);
	const [layout, setLayout] = useState<PromptLibraryLayout>(readStoredLayout);

	useEffect(() => {
		try {
			localStorage.setItem(LAYOUT_STORAGE_KEY, layout);
		} catch {
			// 隐私模式下写不进去，忽略。
		}
	}, [layout]);

	// 筛选变化时回到首批，避免上千条一次性渲染。
	useEffect(() => {
		setVisibleCount(60);
	}, [
		library.filter.keyword,
		library.filter.origin,
		library.filter.favoriteOnly,
		library.filter.category,
		library.filter.tag,
	]);

	const selected = useMemo(
		() => library.entries.find((entry) => entry.id === selectedId) ?? null,
		[library.entries, selectedId],
	);

	// 选中项必须始终落在当前筛选结果里：切来源 / 切分类后自动落到第一条，
	// 否则会出现「左侧列表空了，右侧还挂着上一条详情」的错位。
	useEffect(() => {
		if (!open) {
			setSelectedId(null);
			setShowSources(false);
			setShowAddCustom(false);
			return;
		}
		const stillVisible =
			selectedId !== null && library.filtered.some((entry) => entry.id === selectedId);
		if (!stillVisible) {
			setSelectedId(library.filtered[0]?.id ?? null);
		}
	}, [open, library.filtered, selectedId]);

	/** `prompt` 允许传详情里编辑后的草稿：改动不必先存库也能直接插入。 */
	const insert = (entry: PromptLibraryEntry, prompt: string = entry.prompt) => {
		onInsert(prompt, entry);
		toast.success("已插入提示词", { description: entry.title });
		onOpenChange(false);
	};

	const copy = async (entry: PromptLibraryEntry, prompt: string = entry.prompt) => {
		try {
			await writeClipboardText(prompt);
			toast.copySuccess();
		} catch (caught) {
			toast.error("复制失败", { description: formatError(caught) });
		}
	};

	/** 内置 / 远程的原文不能改（下次拉取会被覆盖），编辑后保存一律落到「我的」。 */
	const saveAsMine = (entry: PromptLibraryEntry, prompt: string) => {
		const id = library.addCustomPrompt({
			title: `${entry.title}（副本）`,
			prompt,
			tags: entry.tags,
			category: entry.category,
			coverUrl: entry.coverUrl,
		});
		library.setFilter({ origin: "custom", category: "all", tag: "all", keyword: "" });
		setSelectedId(id);
		toast.success("已另存到「我的」", { description: entry.title });
	};

	const toggleFavorite = (entry: PromptLibraryEntry) => {
		// 先取反前的状态：toggle 是异步写 store，这行之后 isFavorite 还是旧值。
		const willFavorite = !library.isFavorite(entry.id);
		library.toggleFavorite(entry.id);
		toast.success(willFavorite ? "已收藏" : "已取消收藏", { description: entry.title });
	};

	return (
		<DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
			<DialogPrimitive.Portal>
				<DialogPrimitive.Overlay className="fixed inset-0 z-[70] bg-foreground/30 backdrop-blur-sm data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 duration-200" />
				<DialogPrimitive.Content
					className={cn(
						"fixed left-1/2 top-1/2 z-[70] flex h-[min(82vh,54rem)] w-[min(64rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-2xl outline-none",
						dialogContentMotion,
					)}
					aria-describedby="prompt-library-description"
				>
					<header className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-4 py-3">
						<div className="min-w-0">
							<DialogPrimitive.Title className="flex items-center gap-2 text-sm font-semibold text-foreground">
								<Library className="size-4 text-primary" />
								<span>提示词库</span>
								<span className="text-2xs font-normal text-muted-foreground">
									{library.entries.length} 条 · 内置示例 {library.originCounts.builtin} / 远程源{" "}
									{library.originCounts.remote} / 我的 {library.originCounts.custom}
								</span>
							</DialogPrimitive.Title>
							<DialogPrimitive.Description
								id="prompt-library-description"
								className="mt-1 text-xs text-muted-foreground"
							>
								从内置示例、远程仓库或自建提示词里挑选，一键插入到当前提示词。
							</DialogPrimitive.Description>
						</div>
						<div className="flex shrink-0 items-center gap-2">
							<Button
								type="button"
								variant="outline"
								size="sm"
								className="h-8 text-2xs"
								aria-label="全部立即拉取"
								title="立即拉取全部远程源"
								disabled={library.loading}
								onClick={() => library.refresh(true)}
							>
								<RefreshCw className={cn("size-3.5", library.loading && "animate-spin")} />
								<span>{library.loading ? "拉取中" : "全部拉取"}</span>
							</Button>
							<DialogPrimitive.Close asChild>
								<Button
									type="button"
									variant="ghost"
									size="icon"
									className="size-7"
									aria-label="关闭"
								>
									<X className="size-4" />
								</Button>
							</DialogPrimitive.Close>
						</div>
					</header>

					<div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-2">
						<OriginFilterMenu
							value={library.filter.origin}
							counts={library.originCounts}
							onChange={(origin) => library.setFilter({ origin })}
						/>
						<button
							type="button"
							aria-pressed={library.filter.favoriteOnly}
							aria-label={library.filter.favoriteOnly ? "只看已收藏" : "显示全部"}
							title={
								library.filter.favoriteOnly
									? `只看已收藏（${library.favoriteCount} 条），点击显示全部`
									: `已收藏 ${library.favoriteCount} 条，点击只看收藏`
							}
							onClick={() => library.setFilter({ favoriteOnly: !library.filter.favoriteOnly })}
							className={cn(
								"flex h-8 shrink-0 items-center gap-1 rounded-md border px-2 text-2xs font-medium transition-colors",
								library.filter.favoriteOnly
									? "border-amber-400/50 bg-amber-400/10 text-amber-400"
									: "border-border bg-ide-editor text-muted-foreground hover:bg-ide-list-hover hover:text-foreground",
							)}
						>
							<Star className={cn("size-3.5", library.filter.favoriteOnly && "fill-current")} />
							<span className="tabular-nums">{library.favoriteCount}</span>
						</button>
						<div className="relative min-w-[10rem] flex-1">
							<Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
							<Input
								value={library.filter.keyword}
								onChange={(event) => library.setFilter({ keyword: event.target.value })}
								placeholder="搜索标题、内容或标签"
								className="h-8 rounded-md pl-8 text-xs"
								aria-label="搜索提示词"
							/>
						</div>
						<div
							role="group"
							aria-label="卡片排版"
							className="flex shrink-0 items-center gap-0.5 rounded-md border border-border p-0.5"
						>
							{(
								[
									{ value: "grid", label: "竖版", Icon: LayoutGrid },
									{ value: "list", label: "横版", Icon: Rows3 },
								] as const
							).map(({ value, label, Icon }) => (
								<button
									key={value}
									type="button"
									aria-pressed={layout === value}
									aria-label={`${label}排版`}
									title={`${label}排版`}
									onClick={() => setLayout(value)}
									className={cn(
										"flex items-center gap-1 rounded px-1.5 py-1 text-2xs font-medium transition-colors",
										layout === value
											? "bg-ide-list-active text-foreground"
											: "text-muted-foreground hover:bg-ide-list-hover hover:text-foreground",
									)}
								>
									<Icon className="size-3.5" />
									<span>{label}</span>
								</button>
							))}
						</div>
						<Button
							type="button"
							variant={showSources ? "default" : "outline"}
							size="sm"
							className="h-8 text-2xs"
							onClick={() => setShowSources((value) => !value)}
						>
							<Settings2 className="size-3.5" />
							<span>源管理</span>
						</Button>
						<Button
							type="button"
							variant="outline"
							size="sm"
							className="h-8 text-2xs"
							onClick={() => setShowAddCustom(true)}
						>
							<Plus className="size-3.5" />
							<span>新建</span>
						</Button>
					</div>

					{showSources ? (
						<SourceManager library={library} onBack={() => setShowSources(false)} />
					) : (
						<div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(17rem,21rem)]">
							<div className="flex min-h-0 flex-col border-border md:border-r">
								<FilterChips
									categories={library.categories}
									tags={library.tags}
									filter={library.filter}
									onChange={library.setFilter}
									onReset={library.resetFilter}
								/>
								<div className="min-h-0 flex-1 overflow-y-auto p-3">
									{library.filtered.length === 0 ? (
										<EmptyState
											filter={library.filter}
											onCreate={() => setShowAddCustom(true)}
											onRefresh={() => library.refresh(true)}
											onShowAll={() => library.setFilter({ favoriteOnly: false })}
										/>
									) : (
										<>
											<div
												className={cn(
													layout === "grid"
														? "grid grid-cols-2 gap-2 sm:grid-cols-3"
														: "flex flex-col gap-2",
												)}
											>
												{library.filtered.slice(0, visibleCount).map((entry) => {
													const Card = layout === "grid" ? PromptTile : PromptCard;
													return (
														<Card
															key={entry.id}
															entry={entry}
															selected={entry.id === selectedId}
															favorite={library.isFavorite(entry.id)}
															onSelect={() => setSelectedId(entry.id)}
															onFavorite={() => toggleFavorite(entry)}
															onInsert={() => insert(entry)}
															onCopy={() => copy(entry)}
														/>
													);
												})}
											</div>
											{library.filtered.length > visibleCount ? (
												<Button
													type="button"
													variant="outline"
													size="sm"
													className="mt-2 w-full text-2xs"
													onClick={() => setVisibleCount((count) => count + 60)}
												>
													加载更多（还有 {library.filtered.length - visibleCount} 条）
												</Button>
											) : null}
										</>
									)}
								</div>
							</div>

							<div className="hidden min-h-0 flex-col overflow-y-auto p-3 md:flex">
								{selected ? (
									<EntryDetail
										key={selected.id}
										entry={selected}
										favorite={library.isFavorite(selected.id)}
										onFavorite={() => toggleFavorite(selected)}
										onInsert={(prompt) => insert(selected, prompt)}
										onCopy={(prompt) => void copy(selected, prompt)}
										onSave={
											selected.origin === "custom"
												? (prompt) => {
														library.updateCustomPrompt(selected.id, { prompt });
														toast.success("已保存修改", { description: selected.title });
													}
												: undefined
										}
										onSaveAsMine={
											selected.origin === "custom"
												? undefined
												: (prompt) => saveAsMine(selected, prompt)
										}
										onRemove={
											selected.origin === "custom"
												? () => {
														library.removeCustomPrompt(selected.id);
														setSelectedId(null);
														toast.success("已删除自建提示词");
													}
												: undefined
										}
									/>
								) : (
									<p className="py-10 text-center text-xs text-muted-foreground">
										选择左侧一条提示词查看详情。
									</p>
								)}
							</div>
						</div>
					)}

					{showAddCustom ? (
						<AddCustomDialog
							open={showAddCustom}
							onOpenChange={setShowAddCustom}
							onSave={(input) => {
								const id = library.addCustomPrompt(input);
								// 保存后立刻落到「我的」并选中新条目：否则新提示词会埋在
								// 上千条远程数据后面，用户以为「没保存」。
								library.setFilter({
									origin: "custom",
									category: "all",
									tag: "all",
									keyword: "",
								});
								setSelectedId(id);
								toast.success("已添加自建提示词", { description: input.title });
							}}
						/>
					) : null}
				</DialogPrimitive.Content>
			</DialogPrimitive.Portal>
		</DialogPrimitive.Root>
	);
};

/** 空列表引导：区分「我的一条都没建」和「筛出来是空的」，各自给出可执行动作。 */
const EmptyState: React.FC<{
	filter: PromptLibraryFilter;
	onCreate: () => void;
	onRefresh: () => void;
	onShowAll: () => void;
}> = ({ filter, onCreate, onRefresh, onShowAll }) => {
	const hasQuery =
		filter.keyword.trim().length > 0 || filter.category !== "all" || filter.tag !== "all";

	if (filter.favoriteOnly && !hasQuery) {
		return (
			<div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
				<Star className="size-6 text-muted-foreground/60" />
				<p className="text-xs font-medium text-foreground">这里还没有收藏的提示词</p>
				<p className="max-w-[22rem] text-2xs leading-relaxed text-muted-foreground">
					点卡片右上角的星星即可收藏；收藏后点亮顶部星标就能只看收藏。
				</p>
				<Button
					type="button"
					variant="outline"
					size="sm"
					className="mt-1 h-8 text-2xs"
					onClick={onShowAll}
				>
					显示全部
				</Button>
			</div>
		);
	}

	if (!hasQuery && filter.origin === "custom") {
		return (
			<div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
				<Library className="size-6 text-muted-foreground/60" />
				<p className="text-xs font-medium text-foreground">「我的」还是空的</p>
				<p className="max-w-[22rem] text-2xs leading-relaxed text-muted-foreground">
					点「新建」把常用提示词存下来，下次打开就能一键插入。
				</p>
				<Button type="button" size="sm" className="mt-1 h-8 text-2xs" onClick={onCreate}>
					<Plus className="size-3.5" />
					<span>新建提示词</span>
				</Button>
			</div>
		);
	}

	if (!hasQuery && filter.origin === "remote") {
		return (
			<div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
				<AlertTriangle className="size-6 text-muted-foreground/60" />
				<p className="text-xs font-medium text-foreground">还没拉到远程提示词</p>
				<p className="max-w-[22rem] text-2xs leading-relaxed text-muted-foreground">
					点「全部拉取」重试，或去「源管理」检查源地址是否可用。
				</p>
				<Button
					type="button"
					variant="outline"
					size="sm"
					className="mt-1 h-8 text-2xs"
					onClick={onRefresh}
				>
					<RefreshCw className="size-3.5" />
					<span>全部拉取</span>
				</Button>
			</div>
		);
	}

	return (
		<p className="px-4 py-12 text-center text-xs text-muted-foreground">
			没有匹配的提示词，换个关键词或点「重置」清空筛选。
		</p>
	);
};

/** 提示词库的一级分类：按来源类型划分，和 entry.origin 一一对应。 */
const ORIGIN_FILTERS: ReadonlyArray<{
	value: PromptLibraryOriginFilter;
	label: string;
	hint: string;
}> = [
	{ value: "all", label: "全部", hint: "不区分来源，显示全部提示词" },
	{ value: "builtin", label: "内置示例", hint: "开箱即用的内置示例，无需联网" },
	{ value: "remote", label: "远程源", hint: "从已启用的远程仓库拉取的提示词" },
	{ value: "custom", label: "我的", hint: "你自己新建的提示词" },
];

/** 搜索框左侧的来源下拉：全部 / 内置示例 / 远程源 / 我的，带各来源条数。 */
const OriginFilterMenu: React.FC<{
	value: PromptLibraryOriginFilter;
	counts: PromptOriginCounts;
	onChange: (origin: PromptLibraryOriginFilter) => void;
}> = ({ value, counts, onChange }) => {
	const [open, setOpen] = useState(false);
	const active = ORIGIN_FILTERS.find((item) => item.value === value) ?? ORIGIN_FILTERS[0];

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button
					type="button"
					aria-label={`来源筛选：${active.label}`}
					title={active.hint}
					className="flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border bg-ide-editor px-2 text-2xs font-medium text-foreground transition-colors hover:bg-ide-list-hover"
				>
					<Filter className="size-3.5 shrink-0 text-muted-foreground" />
					<span className="min-w-[2.5rem] text-left">{active.label}</span>
					<ChevronDown className="size-3.5 shrink-0 opacity-50" />
				</button>
			</PopoverTrigger>
			<PopoverContent align="start" sideOffset={4} className="z-[90] w-56 p-1">
				{ORIGIN_FILTERS.map((item) => {
					const selected = item.value === value;
					return (
						<button
							key={item.value}
							type="button"
							title={item.hint}
							onClick={() => {
								onChange(item.value);
								setOpen(false);
							}}
							className={cn(
								"flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors",
								selected
									? "bg-ide-list-active text-foreground"
									: "text-muted-foreground hover:bg-ide-list-hover hover:text-foreground",
							)}
						>
							<Check
								className={cn(
									"size-3.5 shrink-0",
									selected ? "text-primary opacity-100" : "opacity-0",
								)}
							/>
							<span className="min-w-0 flex-1 truncate">{item.label}</span>
							<span className="shrink-0 text-2xs tabular-nums opacity-60">
								{counts[item.value]}
							</span>
						</button>
					);
				})}
				<p className="mt-1 border-t border-border px-2 pt-1.5 pb-1 text-2xs text-muted-foreground">
					默认只看「我的」
				</p>
			</PopoverContent>
		</Popover>
	);
};

/** 二级筛选：分类 + 标签；两者都没有时整块隐藏，把高度让给列表。 */
const FilterChips: React.FC<{
	categories: string[];
	tags: string[];
	filter: PromptLibraryFilter;
	onChange: (patch: Partial<PromptLibraryFilter>) => void;
	onReset: () => void;
}> = ({ categories, tags, filter, onChange, onReset }) => {
	const showCategories = categories.length > 1;
	if (!showCategories && tags.length === 0) return null;

	return (
		<div className="flex shrink-0 flex-col gap-1.5 border-b border-border px-3 py-2">
			{showCategories ? (
				<div className="flex items-start gap-2">
					<span className="mt-0.5 shrink-0 text-2xs font-medium text-muted-foreground">分类</span>
					<div className="flex max-h-16 flex-1 flex-wrap items-center gap-1.5 overflow-y-auto">
						<Chip
							active={filter.category === "all"}
							onClick={() => onChange({ category: "all" })}
							small
						>
							全部
						</Chip>
						{categories.map((category) => (
							<Chip
								key={category}
								active={filter.category === category}
								onClick={() => onChange({ category })}
								small
							>
								{category}
							</Chip>
						))}
					</div>
				</div>
			) : null}
			{tags.length > 0 ? (
				<div className="flex items-start gap-2">
					<span className="mt-0.5 shrink-0 text-2xs font-medium text-muted-foreground">标签</span>
					<div className="flex max-h-16 flex-1 flex-wrap items-center gap-1.5 overflow-y-auto">
						<Chip active={filter.tag === "all"} onClick={() => onChange({ tag: "all" })} small>
							全部
						</Chip>
						{tags.map((tag) => (
							<Chip key={tag} active={filter.tag === tag} onClick={() => onChange({ tag })} small>
								#{tag}
							</Chip>
						))}
					</div>
					<button
						type="button"
						onClick={onReset}
						className="shrink-0 text-2xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
					>
						重置
					</button>
				</div>
			) : null}
		</div>
	);
};

const Chip: React.FC<{
	active?: boolean;
	small?: boolean;
	title?: string;
	children: React.ReactNode;
	onClick?: () => void;
}> = ({ active, small, title, children, onClick }) => (
	<button
		type="button"
		title={title}
		onClick={onClick}
		className={cn(
			"shrink-0 rounded-full border px-2.5 py-0.5 text-2xs font-medium transition-colors",
			active
				? "border-primary bg-primary/10 text-primary"
				: "border-border bg-muted/50 text-muted-foreground hover:bg-ide-list-hover hover:text-foreground",
			small && "px-2 py-px",
		)}
	>
		{children}
	</button>
);

/**
 * 远程提示词封面：按「封面 → 参考图」顺序逐张尝试，全部失败才降级为占位图标。
 * `referrerPolicy="no-referrer"` 是必须的：部分图床（如 cms-assets.youmind.com）
 * 对站外 Referer 直接返回 403，浏览器默认会带上来源页地址，导致图片全部打不开。
 */
const PromptCover: React.FC<{
	entry: PromptLibraryEntry;
	className?: string;
	iconClassName?: string;
}> = ({ entry, className, iconClassName }) => {
	const candidates = useMemo(() => {
		const list = [entry.coverUrl, ...(entry.referenceImageUrls ?? [])].filter(
			(url): url is string => Boolean(url),
		);
		// 自建提示词的封面来自本地素材库，是相对路径；远程源是绝对 URL（原样返回）。
		return Array.from(new Set(list.map((url) => apiResourceURL(url))));
	}, [entry.coverUrl, entry.referenceImageUrls]);
	const [attempt, setAttempt] = useState(0);
	const src = candidates[attempt];

	if (!src) {
		return (
			<span
				className={cn(
					"grid place-items-center bg-gradient-to-br from-muted to-muted/40 text-muted-foreground",
					className,
				)}
			>
				<Library className={cn("size-4", iconClassName)} />
			</span>
		);
	}
	return (
		<img
			key={src}
			src={src}
			alt={entry.title}
			loading="lazy"
			decoding="async"
			referrerPolicy="no-referrer"
			onError={() => setAttempt((value) => value + 1)}
			className={cn("object-cover", className)}
		/>
	);
};

/** 竖版卡片：封面在上、文字在下，配合网格往下排版。 */
const PromptTile: React.FC<{
	entry: PromptLibraryEntry;
	selected: boolean;
	favorite: boolean;
	onSelect: () => void;
	onFavorite: () => void;
	onInsert: () => void;
	onCopy: () => void;
}> = ({ entry, selected, favorite, onSelect, onFavorite, onInsert, onCopy }) => (
	<div
		role="button"
		tabIndex={0}
		onClick={onSelect}
		onKeyDown={(event) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				onSelect();
			}
		}}
		className={cn(
			"group flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-md border bg-ide-panel transition-colors",
			selected
				? "border-primary ring-1 ring-primary/40"
				: "border-border hover:border-border hover:bg-ide-list-hover",
		)}
	>
		<div className="relative min-w-0">
			<PromptCover entry={entry} className="aspect-[4/5] w-full" iconClassName="size-6" />
			<button
				type="button"
				onClick={(event) => {
					event.stopPropagation();
					onFavorite();
				}}
				aria-label={favorite ? "取消收藏" : "收藏"}
				title={favorite ? "取消收藏" : "收藏"}
				className="absolute right-1.5 top-1.5 rounded-full bg-background/80 p-1 text-muted-foreground backdrop-blur-sm transition-colors hover:text-foreground"
			>
				<Star className={cn("size-3.5", favorite && "fill-amber-400 text-amber-400")} />
			</button>
			<div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-end gap-1 bg-gradient-to-t from-black/70 via-black/25 to-transparent p-1.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
				<button
					type="button"
					onClick={(event) => {
						event.stopPropagation();
						onCopy();
					}}
					aria-label="复制提示词"
					title="复制"
					className="pointer-events-auto rounded bg-background/90 p-1 text-foreground hover:bg-background"
				>
					<Copy className="size-3" />
				</button>
				<button
					type="button"
					onClick={(event) => {
						event.stopPropagation();
						onInsert();
					}}
					className="pointer-events-auto rounded bg-primary px-1.5 py-1 text-2xs font-semibold text-primary-foreground hover:bg-primary/90"
				>
					插入
				</button>
			</div>
		</div>
		<div className="flex min-w-0 flex-1 flex-col gap-1 p-2">
			<p className="truncate text-xs font-semibold text-foreground">{entry.title}</p>
			<p className="line-clamp-2 text-2xs leading-snug text-muted-foreground">{entry.prompt}</p>
			<div className="mt-auto flex min-w-0 items-center gap-1.5 pt-1">
				<span className="min-w-0 truncate rounded bg-muted px-1.5 py-px text-2xs text-muted-foreground">
					{entryOriginLabel(entry)}
				</span>
				{entry.tags?.[0] ? (
					<span className="min-w-0 truncate text-2xs text-muted-foreground">#{entry.tags[0]}</span>
				) : null}
			</div>
		</div>
	</div>
);

/** 横版卡片：缩略图在左、文字在右，单列往下排版。 */
const PromptCard: React.FC<{
	entry: PromptLibraryEntry;
	selected: boolean;
	favorite: boolean;
	onSelect: () => void;
	onFavorite: () => void;
	onInsert: () => void;
	onCopy: () => void;
}> = ({ entry, selected, favorite, onSelect, onFavorite, onInsert, onCopy }) => (
	<div
		role="button"
		tabIndex={0}
		onClick={onSelect}
		onKeyDown={(event) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				onSelect();
			}
		}}
		className={cn(
			"group flex cursor-pointer items-stretch gap-2.5 rounded-md border bg-ide-panel p-2 transition-colors",
			selected ? "border-primary ring-1 ring-primary/40" : "border-border hover:bg-ide-list-hover",
		)}
	>
		<PromptCover entry={entry} className="size-[3.25rem] shrink-0 rounded border border-border" />
		<div className="flex min-w-0 flex-1 flex-col justify-between gap-1">
			<div className="flex items-start justify-between gap-2">
				<p className="min-w-0 truncate text-xs font-semibold text-foreground">{entry.title}</p>
				<div className="flex shrink-0 items-center gap-0.5">
					<button
						type="button"
						onClick={(event) => {
							event.stopPropagation();
							onCopy();
						}}
						aria-label="复制提示词"
						title="复制"
						className="rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100 group-focus-within:opacity-100"
					>
						<Copy className="size-3.5" />
					</button>
					<button
						type="button"
						onClick={(event) => {
							event.stopPropagation();
							onFavorite();
						}}
						aria-label={favorite ? "取消收藏" : "收藏"}
						title={favorite ? "取消收藏" : "收藏"}
						className="rounded p-1 text-muted-foreground hover:text-foreground"
					>
						<Star className={cn("size-3.5", favorite && "fill-amber-400 text-amber-400")} />
					</button>
				</div>
			</div>
			<p className="line-clamp-2 text-2xs leading-snug text-muted-foreground">{entry.prompt}</p>
			<div className="flex min-w-0 items-center gap-1.5">
				<span className="min-w-0 truncate rounded bg-muted px-1.5 py-px text-2xs text-muted-foreground">
					{entryOriginLabel(entry)}
				</span>
				{entry.tags?.slice(0, 2).map((tag) => (
					<span key={tag} className="min-w-0 truncate text-2xs text-muted-foreground">
						#{tag}
					</span>
				))}
				<button
					type="button"
					onClick={(event) => {
						event.stopPropagation();
						onInsert();
					}}
					className="ml-auto shrink-0 rounded bg-primary px-2 py-0.5 text-2xs font-semibold text-primary-foreground opacity-0 transition-opacity hover:bg-primary/90 group-hover:opacity-100 group-focus-within:opacity-100"
				>
					插入
				</button>
			</div>
		</div>
	</div>
);

/**
 * 详情面板：提示词正文可以直接编辑。
 * - 改完直接点「插入到提示词」，用的是当前草稿，不必先存库（临时调一版就用它）；
 * - 想留下来再点「保存修改」（「我的」）或「另存为我的」（内置 / 远程原文不改）。
 */
const EntryDetail: React.FC<{
	entry: PromptLibraryEntry;
	favorite: boolean;
	onFavorite: () => void;
	onInsert: (prompt: string) => void;
	onCopy: (prompt: string) => void;
	onRemove?: () => void;
	onSave?: (prompt: string) => void;
	onSaveAsMine?: (prompt: string) => void;
}> = ({ entry, favorite, onFavorite, onInsert, onCopy, onRemove, onSave, onSaveAsMine }) => {
	const [draft, setDraft] = useState(entry.prompt);

	// 切条目 / 保存成功后同步草稿；正在编辑时 entry.prompt 不变，不会被打断。
	useEffect(() => {
		setDraft(entry.prompt);
	}, [entry.id, entry.prompt]);

	const dirty = draft.trim() !== entry.prompt.trim();

	return (
		<div className="flex h-full min-h-0 flex-col gap-3">
			{entry.coverUrl || (entry.referenceImageUrls?.length ?? 0) > 0 ? (
				<PromptCover
					entry={entry}
					className="aspect-[4/3] w-full shrink-0 rounded-md border border-border"
					iconClassName="size-6"
				/>
			) : null}
			{entry.referenceImageUrls &&
			entry.referenceImageUrls.filter((url) => url !== entry.coverUrl).length > 0 ? (
				<div className="flex shrink-0 gap-1.5 overflow-x-auto">
					{entry.referenceImageUrls
						.filter((url) => url !== entry.coverUrl)
						.slice(0, 8)
						.map((url) => (
							<img
								key={url}
								src={url}
								alt=""
								loading="lazy"
								decoding="async"
								referrerPolicy="no-referrer"
								className="size-14 shrink-0 rounded border border-border object-cover"
							/>
						))}
				</div>
			) : null}
			<div>
				<div className="flex items-start justify-between gap-2">
					<h3 className="min-w-0 text-sm font-semibold text-foreground">{entry.title}</h3>
					<button
						type="button"
						onClick={onFavorite}
						aria-label={favorite ? "取消收藏" : "收藏"}
						title={favorite ? "取消收藏" : "收藏"}
						className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground"
					>
						<Star className={cn("size-4", favorite && "fill-amber-400 text-amber-400")} />
					</button>
				</div>
				<div className="mt-1.5 flex flex-wrap items-center gap-1.5">
					<span
						className={cn(
							"rounded px-1.5 py-0.5 text-2xs",
							entry.origin === "custom"
								? "bg-primary/10 text-primary"
								: "bg-muted text-muted-foreground",
						)}
					>
						{entryOriginLabel(entry)}
					</span>
					{entry.origin === "remote" && entry.category !== entry.sourceName ? (
						<span className="rounded bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground">
							{entry.category}
						</span>
					) : null}
					{entry.url ? (
						<a
							href={entry.url}
							target="_blank"
							rel="noreferrer noopener"
							className="inline-flex items-center gap-0.5 text-2xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
						>
							来源
							<ExternalLink className="size-3" />
						</a>
					) : null}
				</div>
			</div>

			{entry.tags && entry.tags.length > 0 ? (
				<div className="flex flex-wrap gap-1.5">
					{entry.tags.map((tag) => (
						<span
							key={tag}
							className="rounded-full bg-muted px-2 py-0.5 text-2xs text-muted-foreground"
						>
							#{tag}
						</span>
					))}
				</div>
			) : null}

			{entry.description ? (
				<p className="text-2xs leading-snug text-muted-foreground">{entry.description}</p>
			) : null}

			<div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-border bg-ide-editor">
				<textarea
					value={draft}
					onChange={(event) => setDraft(event.target.value)}
					aria-label="提示词内容（可直接编辑）"
					spellCheck={false}
					className="min-h-32 w-full flex-1 resize-none bg-transparent p-2.5 font-sans text-xs leading-6 text-foreground outline-none"
				/>
			</div>

			{dirty ? (
				<p className="shrink-0 text-2xs text-amber-500">已修改未保存 · 直接「插入」会用当前文本</p>
			) : null}

			<div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border pt-3">
				<Button
					type="button"
					variant="outline"
					size="sm"
					className="h-8 text-2xs"
					onClick={() => onCopy(draft)}
				>
					<Copy className="size-3.5" />
					<span>复制</span>
				</Button>
				{onRemove ? (
					<Button
						type="button"
						variant="ghost"
						size="sm"
						className="h-8 text-2xs text-destructive hover:text-destructive"
						onClick={onRemove}
					>
						<Trash2 className="size-3.5" />
						<span>删除</span>
					</Button>
				) : null}
				{dirty && onSave ? (
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="h-8 text-2xs"
						onClick={() => onSave(draft)}
					>
						<Check className="size-3.5" />
						<span>保存修改</span>
					</Button>
				) : null}
				{dirty && onSaveAsMine ? (
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="h-8 text-2xs"
						title="内置 / 远程原文不可改，另存一条到「我的」"
						onClick={() => onSaveAsMine(draft)}
					>
						<Check className="size-3.5" />
						<span>另存为我的</span>
					</Button>
				) : null}
				<Button
					type="button"
					size="sm"
					className="ml-auto h-8 text-2xs"
					onClick={() => onInsert(draft)}
				>
					<Plus className="size-3.5" />
					<span>插入到提示词</span>
				</Button>
			</div>
		</div>
	);
};

const SourceManager: React.FC<{
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	library: ReturnType<typeof usePromptLibrary>;
	onBack: () => void;
}> = ({ library, onBack }) => {
	const [name, setName] = useState("");
	const [url, setUrl] = useState("");
	const [error, setError] = useState("");

	const add = () => {
		if (!name.trim() || !url.trim()) {
			setError("请填写源名称与 JSON 地址。");
			return;
		}
		try {
			// 仅做基础校验，真正可用性由拉取结果决定。
			new URL(url.trim());
		} catch {
			setError("JSON 地址格式不正确，应为完整 URL。");
			return;
		}
		library.addSource(name.trim(), url.trim());
		setName("");
		setUrl("");
		setError("");
		library.refresh(true);
	};

	return (
		<div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
			<div className="mb-3 flex items-center justify-between">
				<h3 className="text-sm font-semibold text-foreground">远程提示词源</h3>
				<Button type="button" variant="ghost" size="sm" className="h-8 text-2xs" onClick={onBack}>
					返回
				</Button>
			</div>

			<div className="mb-4 rounded-md border border-border bg-ide-panel p-3">
				<p className="mb-2 text-2xs text-muted-foreground">
					添加返回 JSON 数组的提示词仓库（GitHub Raw / 任意 CORS 接口）。每条需含 title 与 prompt
					字段。
				</p>
				<div className="grid gap-2">
					<Input
						value={name}
						onChange={(event) => {
							setName(event.target.value);
							setError("");
						}}
						placeholder="源名称，如 我的提示词仓库"
						className="h-8 rounded-md text-xs"
						aria-label="源名称"
					/>
					<Input
						value={url}
						onChange={(event) => {
							setUrl(event.target.value);
							setError("");
						}}
						placeholder="https://raw.githubusercontent.com/.../prompts.json"
						className="h-8 rounded-md text-xs"
						aria-label="JSON 地址"
					/>
					{error ? <p className="text-2xs text-destructive">{error}</p> : null}
					<Button type="button" size="sm" className="h-8 justify-self-start text-2xs" onClick={add}>
						<Plus className="size-3.5" />
						<span>添加源</span>
					</Button>
				</div>
			</div>

			{library.sources.length === 0 ? (
				<p className="py-6 text-center text-xs text-muted-foreground">
					还没有远程源，添加上面的地址即可拉取社区提示词。
				</p>
			) : (
				<ul className="space-y-2">
					{library.sources.map((source) => {
						const health = library.sourceHealth[source.id];
						return (
							<li
								key={source.id}
								className="flex items-center gap-3 rounded-md border border-border bg-ide-panel p-2.5"
							>
								<div className="min-w-0 flex-1">
									<div className="flex items-center gap-2">
										<p className="truncate text-xs font-medium text-foreground">{source.name}</p>
										{health?.loading ? (
											<RefreshCw className="size-3 animate-spin text-muted-foreground" />
										) : health?.error ? (
											<AlertTriangle className="size-3 text-destructive" />
										) : null}
									</div>
									<p className="mt-0.5 truncate text-2xs text-muted-foreground">{source.url}</p>
									{health?.error ? (
										<p className="mt-0.5 text-2xs text-destructive">{health.error}</p>
									) : (
										<p className="mt-0.5 text-2xs text-muted-foreground">
											已加载 {health?.count ?? 0} 条
										</p>
									)}
								</div>
								<Button
									type="button"
									variant="outline"
									size="sm"
									className="h-7 text-2xs"
									disabled={health?.loading}
									onClick={() => library.refreshOne(source.id, true)}
								>
									<RefreshCw className={cn("size-3", health?.loading && "animate-spin")} />
									<span>拉取</span>
								</Button>
								<Button
									type="button"
									variant="outline"
									size="sm"
									className="h-7 text-2xs"
									onClick={() => library.toggleSourceEnabled(source.id)}
								>
									{source.enabled ? "已启用" : "已停用"}
								</Button>
								{source.builtin ? (
									<span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground">
										内置
									</span>
								) : (
									<Button
										type="button"
										variant="ghost"
										size="icon"
										className="size-7 text-destructive hover:text-destructive"
										aria-label="删除源"
										title="删除源"
										onClick={() => library.removeSource(source.id)}
									>
										<Trash2 className="size-3.5" />
									</Button>
								)}
							</li>
						);
					})}
				</ul>
			)}
		</div>
	);
};

const AddCustomDialog: React.FC<{
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onSave: (input: {
		title: string;
		prompt: string;
		tags?: string[];
		category?: string;
		coverUrl?: string;
	}) => void;
}> = ({ open, onOpenChange, onSave }) => {
	const [title, setTitle] = useState("");
	const [prompt, setPrompt] = useState("");
	const [category, setCategory] = useState("");
	const [tags, setTags] = useState("");
	const [coverUrl, setCoverUrl] = useState("");
	const [error, setError] = useState("");
	const [showCoverLibrary, setShowCoverLibrary] = useState(false);

	// 复用项目素材库（含上传）：只在选封面时才拉列表，避免每次打开都请求。
	const { data: coverAssets, mutate: revalidateCoverAssets } = useSWR(
		open && showCoverLibrary ? "prompt-library:cover-assets" : null,
		() => getMediaAssets({ kind: "image" }),
	);

	// 弹窗关掉就把选图弹窗一并收起，避免下次打开时残留并自动弹出。
	useEffect(() => {
		if (!open) setShowCoverLibrary(false);
	}, [open]);

	const reset = () => {
		setTitle("");
		setPrompt("");
		setCategory("");
		setTags("");
		setCoverUrl("");
		setError("");
	};

	const save = () => {
		if (!title.trim() || !prompt.trim()) {
			setError("请填写名称与提示词内容。");
			return;
		}
		onSave({
			title: title.trim(),
			prompt: prompt.trim(),
			category: category.trim() || undefined,
			coverUrl: coverUrl.trim() || undefined,
			tags: tags
				.split(/[,，;；]/)
				.map((tag) => tag.trim())
				.filter(Boolean),
		});
		reset();
		onOpenChange(false);
	};

	return (
		<DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
			<DialogPrimitive.Portal>
				<DialogPrimitive.Overlay className="fixed inset-0 z-[80] bg-foreground/30 backdrop-blur-sm data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 duration-200" />
				<DialogPrimitive.Content
					className={cn(
						"fixed left-1/2 top-1/2 z-[80] flex w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-2xl outline-none",
						dialogContentMotion,
					)}
					aria-describedby="prompt-library-add-description"
				>
					<header className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
						<DialogPrimitive.Title className="text-sm font-semibold text-foreground">
							新建提示词
						</DialogPrimitive.Title>
						<DialogPrimitive.Close asChild>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								className="size-7"
								aria-label="关闭"
							>
								<X className="size-4" />
							</Button>
						</DialogPrimitive.Close>
					</header>
					<DialogPrimitive.Description id="prompt-library-add-description" className="sr-only">
						创建一条可复用的自建提示词。
					</DialogPrimitive.Description>
					<div className="min-h-0 space-y-3 overflow-y-auto p-4">
						{error ? <p className="text-2xs text-destructive">{error}</p> : null}
						<div className="grid gap-1.5">
							<label className="text-2xs font-semibold text-muted-foreground">名称</label>
							<Input
								value={title}
								onChange={(event) => {
									setTitle(event.target.value);
									setError("");
								}}
								placeholder="如 电影感空镜"
								className="h-8 rounded-md text-xs"
							/>
						</div>
						<div className="grid gap-1.5">
							<label className="text-2xs font-semibold text-muted-foreground">
								画风参考图（可选）
							</label>
							<div className="flex items-center gap-2.5">
								<button
									type="button"
									onClick={() => setShowCoverLibrary(true)}
									aria-label={coverUrl ? "更换画风参考图" : "从素材库选择画风参考图"}
									title="从素材库选择"
									className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-md border border-dashed border-border bg-muted/40 text-muted-foreground transition-colors hover:border-input hover:text-foreground"
								>
									{coverUrl ? (
										<img src={apiResourceURL(coverUrl)} alt="" className="size-full object-cover" />
									) : (
										<ImagePlus className="size-5" />
									)}
								</button>
								<div className="min-w-0 flex-1">
									<p className="text-2xs leading-snug text-muted-foreground">
										从素材库选一张图当封面，以后不用读文字也能认出画风。
									</p>
									<div className="mt-1 flex items-center gap-2 text-2xs">
										<button
											type="button"
											onClick={() => setShowCoverLibrary(true)}
											className="text-primary hover:underline"
										>
											{coverUrl ? "更换" : "从素材库选择"}
										</button>
										{coverUrl ? (
											<button
												type="button"
												onClick={() => setCoverUrl("")}
												className="text-muted-foreground hover:text-destructive hover:underline"
											>
												移除
											</button>
										) : null}
									</div>
								</div>
							</div>
						</div>
						<div className="grid gap-1.5 sm:grid-cols-2">
							<div className="grid gap-1.5">
								<label className="text-2xs font-semibold text-muted-foreground">分类（可选）</label>
								<Input
									value={category}
									onChange={(event) => setCategory(event.target.value)}
									placeholder="如 画面"
									className="h-8 rounded-md text-xs"
								/>
							</div>
							<div className="grid gap-1.5">
								<label className="text-2xs font-semibold text-muted-foreground">
									标签（可选，逗号分隔）
								</label>
								<Input
									value={tags}
									onChange={(event) => setTags(event.target.value)}
									placeholder="如 电影感, 空镜"
									className="h-8 rounded-md text-xs"
								/>
							</div>
						</div>
						<div className="grid gap-1.5">
							<label className="text-2xs font-semibold text-muted-foreground">提示词</label>
							<Textarea
								value={prompt}
								onChange={(event) => {
									setPrompt(event.target.value);
									setError("");
								}}
								placeholder="输入可直接用于生成的提示词正文…"
								className="min-h-36 resize-y rounded-md text-xs leading-6"
							/>
						</div>
					</div>
					<footer className="flex shrink-0 justify-end gap-2 border-t border-border px-4 py-3">
						<DialogPrimitive.Close asChild>
							<Button type="button" variant="ghost" size="sm" className="text-2xs">
								取消
							</Button>
						</DialogPrimitive.Close>
						<Button type="button" size="sm" className="text-2xs" onClick={save}>
							<Plus className="size-3.5" />
							<span>保存</span>
						</Button>
					</footer>
				</DialogPrimitive.Content>
			</DialogPrimitive.Portal>

			{/* 复用项目素材库选择器（含上传），层级抬到新建弹窗之上。 */}
			<MaterialLibraryImportDialog
				open={showCoverLibrary}
				assetKind="image"
				confirmLabel="用这张图"
				description="从素材库选一张图片作为画风参考，也可以直接上传。"
				mediaAssets={coverAssets?.assets ?? []}
				selectionMode="single"
				contentClassName="z-[95]"
				overlayClassName="z-[94]"
				onOpenChange={(next) => {
					if (!next) setShowCoverLibrary(false);
				}}
				onRefreshAssets={() => void revalidateCoverAssets()}
				onUploadAsset={(file) => uploadMediaAsset(file)}
				onConfirmSelection={(assets) => {
					const asset = assets[0];
					if (asset?.url) setCoverUrl(asset.url);
					setShowCoverLibrary(false);
				}}
			/>
		</DialogPrimitive.Root>
	);
};
