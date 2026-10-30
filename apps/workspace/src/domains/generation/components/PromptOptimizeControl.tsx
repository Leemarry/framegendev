import { ChevronDown, Loader2, Sparkles, Wand2 } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { generationComposerToolbarButtonClassName } from "@/domains/generation/components/GenerationComposerPanel";
import { PromptOptimizePicker } from "@/domains/generation/components/PromptOptimizePicker";
import { PromptOptimizeModelPicker } from "@/domains/generation/components/PromptOptimizeModelPicker";
import type { PromptInsertItem } from "@/domains/generation/components/PromptSlashCommand";
import type { PromptOptimizeModelOption } from "@/domains/generation/hooks/usePromptOptimize";
import { Button } from "@/shared/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { cn } from "@/shared/lib/utils";

export interface PromptOptimizeControlProps {
	canOptimize: boolean;
	canGenerate?: boolean;
	codexAvailable?: boolean;
	disabled?: boolean;
	isOptimizing: boolean;
	items: PromptInsertItem[];
	modelOptions: PromptOptimizeModelOption[];
	onOptimize: (item: PromptInsertItem) => void;
	onOptimizeAndSubmit: (item: PromptInsertItem) => void;
	onSelectModel: (routeId: string) => void;
	selectedModelRouteId?: string | null;
}

export const PromptOptimizeControl: React.FC<PromptOptimizeControlProps> = ({
	canOptimize,
	canGenerate = false,
	codexAvailable = false,
	disabled = false,
	isOptimizing,
	items,
	modelOptions,
	onOptimize,
	onOptimizeAndSubmit,
	onSelectModel,
	selectedModelRouteId,
}) => {
	const [open, setOpen] = useState(false);
	const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
	const unavailable = disabled || isOptimizing;
	const selectedItem = useMemo(
		() => items.find((item) => item.id === selectedItemId) ?? null,
		[items, selectedItemId],
	);
	const selectedModelOption =
		modelOptions.find((option) => option.id === selectedModelRouteId) ??
		(codexAvailable ? null : (modelOptions[0] ?? null));
	const modelSelectorDisabled = (!codexAvailable && modelOptions.length === 0) || isOptimizing;

	useEffect(() => {
		if (selectedItemId && !items.some((item) => item.id === selectedItemId)) {
			setSelectedItemId(null);
		}
	}, [items, selectedItemId]);

	const runOptimize = () => {
		if (!selectedItem) return;
		onOptimize(selectedItem);
		setOpen(false);
	};

	const runOptimizeAndSubmit = () => {
		if (!selectedItem) return;
		onOptimizeAndSubmit(selectedItem);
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
						"min(30rem, calc(var(--radix-popover-content-available-height, 30rem) - 0.5rem))",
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
						setSelectedItemId(item.id);
					}}
					selectedItemId={selectedItemId}
				/>
				{selectedItem ? (
					<div className="mt-[var(--generation-popover-gap)] flex shrink-0 flex-col gap-2 border-t border-border pt-[var(--generation-popover-gap)]">
						<p className="min-w-0 truncate text-2xs text-muted-foreground">
							已选择：<span className="font-semibold text-foreground">{selectedItem.name}</span>
						</p>
						<div className="flex min-w-0 items-center justify-end gap-2">
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={unavailable}
								className="h-[var(--generation-control-height)] rounded-[var(--generation-control-radius)] border-0 bg-muted px-[var(--generation-control-padding-x)] text-2xs font-semibold text-foreground shadow-none hover:bg-ide-list-hover"
								onClick={runOptimize}
							>
								<Wand2 className="size-4 text-primary" />
								<span>优化</span>
							</Button>
							<Button
								type="button"
								size="sm"
								disabled={unavailable || !canGenerate}
								title={canGenerate ? "优化并生成" : "当前生成模型不可用"}
								className="h-[var(--generation-control-height)] rounded-[var(--generation-control-radius)] bg-primary px-[var(--generation-control-padding-x)] text-2xs font-semibold text-primary-foreground shadow-none hover:bg-primary/90 disabled:bg-muted disabled:text-muted-foreground"
								onClick={runOptimizeAndSubmit}
							>
								<Sparkles className="size-4" />
								<span>优化并生成</span>
							</Button>
						</div>
					</div>
				) : null}
			</PopoverContent>
		</Popover>
	);
};
