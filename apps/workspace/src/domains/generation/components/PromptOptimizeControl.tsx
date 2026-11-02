import { ChevronDown, Loader2, Sparkles, Square, Wand2 } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { generationComposerToolbarButtonClassName } from "@/domains/generation/components/GenerationComposerPanel";
import { PromptOptimizePicker } from "@/domains/generation/components/PromptOptimizePicker";
import {
	PromptPackChips,
	PromptPackSelect,
} from "@/domains/generation/components/GenerationSettingsForm";
import { PromptOptimizeModelPicker } from "@/domains/generation/components/PromptOptimizeModelPicker";
import { PromptFlowHelp } from "@/domains/generation/components/PromptFlowHelp";
import type { PromptInsertItem } from "@/domains/generation/components/PromptSlashCommand";
import type { PromptOptimizeModelOption } from "@/domains/generation/hooks/usePromptOptimize";
import {
	defaultPromptPackId,
	rememberPromptPackId,
} from "@/domains/generation/lib/last-used-model";
import { Button } from "@/shared/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { cn } from "@/shared/lib/utils";

export interface PromptOptimizeControlProps {
	canOptimize: boolean;
	allowEmptyReference?: boolean;
	canGenerate?: boolean;
	/** 视频分镜才显示“关联上一段剧情”：需要视频 + 分镜段 + 段 ID。 */
	canReferencePreviousShot?: boolean;
	codexAvailable?: boolean;
	disabled?: boolean;
	isOptimizing: boolean;
	appendItemIds: string[];
	appendText: string;
	onAppendItemIdsChange: (ids: string[]) => void;
	onAppendTextChange: (text: string) => void;
	items: PromptInsertItem[];
	modelOptions: PromptOptimizeModelOption[];
	/** 优化进行中时把按钮切成「停止」；缺省保持原来的不可点状态。 */
	onCancel?: () => void;
	/** 这条任务真正开始的时刻：切走再切回来，等待时长接着之前的算。 */
	optimizingStartedAt?: number;
	onOptimize: (
		item: PromptInsertItem,
		instructions?: string,
		appendItems?: PromptInsertItem[],
		appendText?: string,
	) => void;
	onOptimizeAndSubmit: (
		item: PromptInsertItem,
		instructions?: string,
		appendItems?: PromptInsertItem[],
		appendText?: string,
	) => void;
	onReferencePreviousShotChange?: (checked: boolean) => void;
	onSelectModel: (routeId: string) => void;
	referencePreviousShot?: boolean;
	selectedModelRouteId?: string | null;
	projectStyleControl?: React.ReactNode;
	styleEditorOpen?: boolean;
}

export const PromptOptimizeControl: React.FC<PromptOptimizeControlProps> = ({
	canOptimize,
	allowEmptyReference = false,
	canGenerate = false,
	canReferencePreviousShot = false,
	codexAvailable = false,
	disabled = false,
	isOptimizing,
	appendItemIds,
	appendText,
	onAppendItemIdsChange,
	onAppendTextChange,
	items,
	modelOptions,
	onCancel,
	optimizingStartedAt,
	onOptimize,
	onOptimizeAndSubmit,
	onReferencePreviousShotChange,
	onSelectModel,
	referencePreviousShot = true,
	selectedModelRouteId,
	projectStyleControl,
	styleEditorOpen = false,
}) => {
	const [open, setOpen] = useState(false);
	// 让用户看得见「已经等了多久」：上游迟迟不回时，光一个转圈说不清状况。
	const [now, setNow] = useState(() => Date.now());
	const localStartedAtRef = useRef<number | null>(null);
	const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
	// 追加项：优化完成后原样拼上，不交给大模型改写。
	const seededItemRef = useRef(false);
	const unavailable = disabled || isOptimizing;
	const selectedItem = useMemo(
		() => items.find((item) => item.id === selectedItemId) ?? null,
		[items, selectedItemId],
	);
	const appendItems = useMemo(
		() => appendItemIds.flatMap((id) => items.find((item) => item.id === id) ?? []),
		[appendItemIds, items],
	);
	const missingAppendItems = appendItems.length !== appendItemIds.length;
	const effectiveItem =
		selectedItem ??
		(allowEmptyReference ? { id: "", categoryLabel: "", name: "视频专项优化", prompt: "" } : null);
	const selectedModelOption =
		modelOptions.find((option) => option.id === selectedModelRouteId) ??
		(codexAvailable ? null : (modelOptions[0] ?? null));
	const modelSelectorDisabled = (!codexAvailable && modelOptions.length === 0) || isOptimizing;

	useEffect(() => {
		if (!isOptimizing) {
			localStartedAtRef.current = null;
			return;
		}
		// 没有外部开始时间（组件内直连那条路）时，就从转圈这一刻算起。
		localStartedAtRef.current = Date.now();
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [isOptimizing]);
	const startedAt = optimizingStartedAt ?? localStartedAtRef.current ?? now;
	const elapsedSeconds = isOptimizing ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;

	useEffect(() => {
		if (selectedItemId && !items.some((item) => item.id === selectedItemId)) {
			setSelectedItemId(null);
		}
	}, [items, selectedItemId]);

	// 技能包列表到齐后，默认选中用户上一次优化用过的那个，省得每次重选。
	useEffect(() => {
		if (seededItemRef.current || items.length === 0) return;
		seededItemRef.current = true;
		const remembered = defaultPromptPackId(items);
		if (remembered) setSelectedItemId(remembered);
	}, [items]);

	const runOptimize = () => {
		if (!effectiveItem) return;
		onOptimize(effectiveItem, undefined, appendItems, appendText);
		setOpen(false);
	};

	const runOptimizeAndSubmit = () => {
		if (!effectiveItem) return;
		onOptimizeAndSubmit(effectiveItem, undefined, appendItems, appendText);
		setOpen(false);
	};

	/*
	 * 进行中时按钮直接变成「停止」：额度不足、上游不响应时，用户不用干等，
	 * 也不用等超时——按一下就能自己结束。
	 */
	if (isOptimizing && onCancel) {
		return (
			<Button
				type="button"
				variant="outline"
				size="sm"
				aria-label="停止优化提示词"
				title="停止优化提示词"
				className={cn(
					generationComposerToolbarButtonClassName(),
					"text-destructive hover:bg-destructive/10",
				)}
				onClick={onCancel}
			>
				<Square className="size-3.5" />
				<span>停止 · {elapsedSeconds}s</span>
			</Button>
		);
	}

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<Button
					type="button"
					variant="outline"
					size="sm"
					aria-label="优化提示词"
					title={canOptimize ? "优化提示词" : "选择技能包"}
					disabled={unavailable}
					className={cn(
						generationComposerToolbarButtonClassName(),
						open && "bg-ide-list-active text-ide-list-active-foreground",
					)}
				>
					{isOptimizing ? (
						<Loader2 className="size-4 animate-spin text-primary" />
					) : (
						<Wand2 className="size-4 text-primary" />
					)}
					<span>优化提示词</span>
					<ChevronDown className="size-3.5 text-muted-foreground" />
				</Button>
			</PopoverTrigger>
			<PopoverContent
				side="top"
				align="end"
				aria-label="技能包"
				onInteractOutside={(event) => {
					if (styleEditorOpen) event.preventDefault();
				}}
				onEscapeKeyDown={(event) => {
					if (styleEditorOpen) event.preventDefault();
				}}
				className="flex w-[min(32rem,var(--generation-popover-max-inline))] flex-col overflow-y-auto overscroll-contain rounded-[var(--generation-popover-radius)] border-border bg-popover p-0 text-popover-foreground shadow-xl"
				style={{
					maxHeight:
						"min(42rem, calc(var(--radix-popover-content-available-height, 42rem) - 0.5rem))",
				}}
			>
				{/*
				 * 上固定、中滚动、下固定：过去整块浮窗一起滚，技能包列表被 flex 压成一行高，
				 * 用户只能看见一个小缝。现在列表自己滚，其余区块不再抢它的高度。
				 */}
				<div className="flex shrink-0 flex-col gap-2 px-[var(--generation-popover-padding-lg)] pb-[var(--generation-popover-padding)] pt-[var(--generation-popover-padding-lg)]">
					<p className="text-xs text-muted-foreground">
						优化会改写完整提示词，可能改变画面要求；项目风格在生成时另行加入。
					</p>
					<div className="flex min-w-0 items-center gap-2">
						<span className="shrink-0 text-2xs font-semibold text-muted-foreground">优化模型</span>
						<PromptOptimizeModelPicker
							className="min-w-0 flex-1"
							codexAvailable={codexAvailable}
							disabled={modelSelectorDisabled}
							selectedOption={selectedModelOption}
							options={modelOptions}
							onSelectCodex={() => onSelectModel("")}
							onSelectRoute={onSelectModel}
						/>
					</div>
				</div>
				<PromptOptimizePicker
					items={items}
					onSelect={(item) => {
						const next = selectedItemId === item.id ? null : item.id;
						if (next) rememberPromptPackId(next);
						setSelectedItemId(next);
					}}
					selectedItemId={selectedItemId}
				/>
				<div className="flex shrink-0 flex-col gap-[var(--generation-popover-gap)] border-t border-border px-[var(--generation-popover-padding-lg)] py-[var(--generation-popover-padding-lg)]">
					{projectStyleControl ? <div className="min-w-0">{projectStyleControl}</div> : null}
					{/*
					 * 追加项：只做原样拼接，不进入改写。版式、视图数量、无文字这类
					 * 硬约束放这里，优化模型看不到，也就改不动。
					 */}
					<div className="flex min-w-0 items-center gap-2">
						<span className="shrink-0 text-2xs font-semibold text-muted-foreground">追加</span>
						<PromptFlowHelp />
						<PromptPackSelect
							ariaLabel="追加提示词"
							disabled={isOptimizing || !items.length}
							items={items}
							multiple
							selectedIds={appendItemIds}
							onSelect={(id) =>
								onAppendItemIdsChange(
									appendItemIds.includes(id)
										? appendItemIds.filter((value) => value !== id)
										: [...appendItemIds, id],
								)
							}
						/>
					</div>
					<div className="max-h-16 shrink-0 overflow-y-auto">
						<PromptPackChips
							disabled={isOptimizing}
							items={appendItems}
							onRemove={(id) =>
								onAppendItemIdsChange(appendItemIds.filter((value) => value !== id))
							}
						/>
					</div>
					{missingAppendItems ? (
						<button
							type="button"
							className="text-left text-xs text-destructive"
							onClick={() => onAppendItemIdsChange(appendItems.map((item) => item.id))}
						>
							部分追加提示词不可用，点击移除失效项
						</button>
					) : null}
					<label className="flex shrink-0 flex-col gap-1">
						<span className="text-2xs font-semibold text-foreground">补充内容（可选）</span>
						<textarea
							aria-label="补充内容"
							className="min-h-[3rem] w-full resize-y rounded-[var(--generation-control-radius)] border border-input bg-background px-2 py-1.5 text-xs leading-snug text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							disabled={isOptimizing}
							onChange={(event) => onAppendTextChange(event.target.value)}
							placeholder="输入要原样追加给生成模型的内容"
							rows={2}
							value={appendText}
						/>
					</label>
					{canReferencePreviousShot ? (
						<div className="border-t border-border pt-[var(--generation-popover-gap)]">
							<label className="flex min-w-0 cursor-pointer items-start gap-2">
								<input
									type="checkbox"
									className="mt-0.5 size-3.5 shrink-0 cursor-pointer accent-primary"
									checked={referencePreviousShot}
									disabled={isOptimizing}
									onChange={(event) => onReferencePreviousShotChange?.(event.target.checked)}
								/>
								<span className="min-w-0">
									<span className="block text-2xs font-semibold text-foreground">
										关联上一段剧情
									</span>
									<span className="mt-0.5 block text-2xs font-normal leading-snug text-muted-foreground">
										读取上一镜原文与已保存的优化结果；起段、换场或时间跳跃时不生效。
									</span>
								</span>
							</label>
						</div>
					) : null}
					<div className="flex flex-col gap-2 border-t border-border pt-[var(--generation-popover-gap)]">
						<p className="min-w-0 text-2xs text-muted-foreground">
							{selectedItem ? (
								<>
									已选择：
									<span className="font-semibold text-foreground">{selectedItem.name}</span>
									<span className="ml-1 text-muted-foreground">（再次点击可取消）</span>
								</>
							) : allowEmptyReference ? (
								"未选择提示词，将使用视频专项优化。"
							) : (
								"请选择优化提示词。"
							)}
						</p>
						<div className="flex min-w-0 items-center justify-end gap-2">
							{selectedItem ? (
								<Button
									type="button"
									variant="ghost"
									size="sm"
									disabled={isOptimizing}
									className="mr-auto h-[var(--generation-control-height)] px-1 text-2xs font-normal text-muted-foreground hover:text-foreground"
									onClick={() => setSelectedItemId(null)}
								>
									清除选择
								</Button>
							) : null}
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={unavailable || !effectiveItem || missingAppendItems}
								className="h-[var(--generation-control-height)] rounded-[var(--generation-control-radius)] border-0 bg-muted px-[var(--generation-control-padding-x)] text-2xs font-semibold text-foreground shadow-none hover:bg-ide-list-hover"
								onClick={runOptimize}
							>
								<Wand2 className="size-4 text-primary" />
								<span>优化</span>
							</Button>
							<Button
								type="button"
								size="sm"
								disabled={unavailable || !canGenerate || !effectiveItem || missingAppendItems}
								title={canGenerate ? "优化并生成" : "当前生成模型不可用"}
								className="h-[var(--generation-control-height)] rounded-[var(--generation-control-radius)] bg-primary px-[var(--generation-control-padding-x)] text-2xs font-semibold text-primary-foreground shadow-none hover:bg-primary/90 disabled:bg-muted disabled:text-muted-foreground"
								onClick={runOptimizeAndSubmit}
							>
								<Sparkles className="size-4" />
								<span>优化并生成</span>
							</Button>
						</div>
					</div>
				</div>
			</PopoverContent>
		</Popover>
	);
};
