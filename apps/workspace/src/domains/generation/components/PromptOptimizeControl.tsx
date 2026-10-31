import { ChevronDown, Loader2, Sparkles, Wand2 } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { generationComposerToolbarButtonClassName } from "@/domains/generation/components/GenerationComposerPanel";
import { PromptOptimizePicker } from "@/domains/generation/components/PromptOptimizePicker";
import { PromptOptimizeModelPicker } from "@/domains/generation/components/PromptOptimizeModelPicker";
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
	items: PromptInsertItem[];
	modelOptions: PromptOptimizeModelOption[];
	onOptimize: (item: PromptInsertItem, instructions?: string) => void;
	onOptimizeAndSubmit: (item: PromptInsertItem, instructions?: string) => void;
	onReferencePreviousShotChange?: (checked: boolean) => void;
	onSelectModel: (routeId: string) => void;
	referencePreviousShot?: boolean;
	selectedModelRouteId?: string | null;
}

export const PromptOptimizeControl: React.FC<PromptOptimizeControlProps> = ({
	canOptimize,
	allowEmptyReference = false,
	canGenerate = false,
	canReferencePreviousShot = false,
	codexAvailable = false,
	disabled = false,
	isOptimizing,
	items,
	modelOptions,
	onOptimize,
	onOptimizeAndSubmit,
	onReferencePreviousShotChange,
	onSelectModel,
	referencePreviousShot = true,
	selectedModelRouteId,
}) => {
	const [open, setOpen] = useState(false);
	const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
	const seededItemRef = useRef(false);
	const [note, setNote] = useState("");
	const unavailable = disabled || isOptimizing;
	const selectedItem = useMemo(
		() => items.find((item) => item.id === selectedItemId) ?? null,
		[items, selectedItemId],
	);
	const noteText = note.trim();
	// 不选技能包时，输入框里的内容本身就是优化参考；选了技能包时，
	// 输入框内容作为额外要求，和技能包一起送给服务端。
	const customItem = useMemo<PromptInsertItem | null>(
		() =>
			noteText
				? {
						categoryLabel: "自定义",
						id: "",
						name: "自定义参考",
						prompt: noteText,
						sourceLabel: "自定义",
					}
				: null,
		[noteText],
	);
	const effectiveItem =
		selectedItem ??
		customItem ??
		(allowEmptyReference ? { id: "", categoryLabel: "", name: "视频专项优化", prompt: "" } : null);
	const selectedModelOption =
		modelOptions.find((option) => option.id === selectedModelRouteId) ??
		(codexAvailable ? null : (modelOptions[0] ?? null));
	const modelSelectorDisabled = (!codexAvailable && modelOptions.length === 0) || isOptimizing;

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
		onOptimize(effectiveItem, selectedItem ? noteText || undefined : undefined);
		setOpen(false);
	};

	const runOptimizeAndSubmit = () => {
		if (!effectiveItem) return;
		onOptimizeAndSubmit(effectiveItem, selectedItem ? noteText || undefined : undefined);
		setOpen(false);
	};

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
				className="flex w-[min(26rem,var(--generation-popover-max-inline))] flex-col overflow-hidden rounded-[var(--generation-popover-radius)] border-border bg-popover p-[var(--generation-popover-padding)] text-popover-foreground shadow-xl"
				style={{
					maxHeight:
						"min(34rem, calc(var(--radix-popover-content-available-height, 34rem) - 0.5rem))",
				}}
			>
				<div className="mb-[var(--generation-popover-gap)] flex min-w-0 items-center gap-2">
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
				<PromptOptimizePicker
					items={items}
					onSelect={(item) => {
						const next = selectedItemId === item.id ? null : item.id;
						if (next) rememberPromptPackId(next);
						setSelectedItemId(next);
					}}
					selectedItemId={selectedItemId}
				/>
				<label className="mt-[var(--generation-popover-gap)] flex shrink-0 flex-col gap-1">
					<span className="text-2xs font-semibold text-foreground">
						{selectedItem ? "补充要求（可选）" : "自定义参考（可选）"}
					</span>
					<textarea
						aria-label="优化参考或补充要求"
						className="min-h-[3.75rem] w-full resize-y rounded-[var(--generation-control-radius)] border border-input bg-background px-2 py-1.5 text-xs leading-snug text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						disabled={isOptimizing}
						onChange={(event) => setNote(event.target.value)}
						placeholder={
							selectedItem
								? "补充这次优化的要求，会随技能包一起交给模型，例如：保留门框风铃的声音，镜头更慢。"
								: "不选技能包时，可直接写一段参考内容，例如：电影感镜头，明确主体运动、景别变化和光线方向。"
						}
						rows={3}
						value={note}
					/>
				</label>
				{canReferencePreviousShot ? (
					<div className="mt-[var(--generation-popover-gap)] border-t border-border pt-[var(--generation-popover-gap)]">
						<label className="flex min-w-0 cursor-pointer items-start gap-2">
							<input
								type="checkbox"
								className="mt-0.5 size-3.5 shrink-0 cursor-pointer accent-primary"
								checked={referencePreviousShot}
								disabled={isOptimizing}
								onChange={(event) => onReferencePreviousShotChange?.(event.target.checked)}
							/>
							<span className="min-w-0">
								<span className="block text-2xs font-semibold text-foreground">关联上一段剧情</span>
								<span className="mt-0.5 block text-2xs font-normal leading-snug text-muted-foreground">
									读取上一镜原文与已保存的优化结果；起段、换场或时间跳跃时不生效。
								</span>
							</span>
						</label>
					</div>
				) : null}
				<div className="mt-[var(--generation-popover-gap)] flex shrink-0 flex-col gap-2 border-t border-border pt-[var(--generation-popover-gap)]">
					<p className="min-w-0 text-2xs text-muted-foreground">
						{selectedItem ? (
							<>
								已选择：
								<span className="font-semibold text-foreground">{selectedItem.name}</span>
								<span className="ml-1 text-muted-foreground">（再次点击可取消）</span>
							</>
						) : customItem ? (
							<>
								将使用<span className="font-semibold text-foreground">自定义参考</span>
								，不附加技能包。
							</>
						) : allowEmptyReference ? (
							"未选择提示词，将使用视频专项优化。"
						) : (
							"未选择技能包；可直接在上方输入自定义参考。"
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
							disabled={unavailable || !effectiveItem}
							className="h-[var(--generation-control-height)] rounded-[var(--generation-control-radius)] border-0 bg-muted px-[var(--generation-control-padding-x)] text-2xs font-semibold text-foreground shadow-none hover:bg-ide-list-hover"
							onClick={runOptimize}
						>
							<Wand2 className="size-4 text-primary" />
							<span>优化</span>
						</Button>
						<Button
							type="button"
							size="sm"
							disabled={unavailable || !canGenerate || !effectiveItem}
							title={canGenerate ? "优化并生成" : "当前生成模型不可用"}
							className="h-[var(--generation-control-height)] rounded-[var(--generation-control-radius)] bg-primary px-[var(--generation-control-padding-x)] text-2xs font-semibold text-primary-foreground shadow-none hover:bg-primary/90 disabled:bg-muted disabled:text-muted-foreground"
							onClick={runOptimizeAndSubmit}
						>
							<Sparkles className="size-4" />
							<span>优化并生成</span>
						</Button>
					</div>
				</div>
			</PopoverContent>
		</Popover>
	);
};
