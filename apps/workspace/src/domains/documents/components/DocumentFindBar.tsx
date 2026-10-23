import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";

interface DocumentFindBarProps {
	count: number;
	focusNonce?: number;
	onClose: () => void;
	onNext: () => void;
	onPrevious: () => void;
	onQueryChange: (query: string) => void;
	position: number;
	query: string;
}

/** 正文查找条：匹配计数与上一个/下一个，Escape 关闭。 */
export function DocumentFindBar({
	count,
	focusNonce = 0,
	onClose,
	onNext,
	onPrevious,
	onQueryChange,
	position,
	query,
}: DocumentFindBarProps) {
	const inputRef = useRef<HTMLInputElement>(null);
	useEffect(() => {
		inputRef.current?.focus();
	}, [focusNonce]);
	const label = !query.trim()
		? "输入关键词查找正文"
		: count === 0
			? "没有匹配结果"
			: `第 ${position + 1} 个匹配共 ${count} 个`;
	return (
		<div
			role="search"
			aria-label="正文内查找"
			className="mb-3 flex flex-wrap items-center gap-1.5 rounded-sm border border-border bg-card px-2 py-1.5 shadow-sm"
		>
			<Search className="size-3.5 shrink-0 text-muted-foreground" />
			<Input
				ref={inputRef}
				aria-label="查找正文"
				value={query}
				placeholder="查找正文"
				className="h-7 min-w-40 flex-1 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:ring-0"
				onChange={(event) => onQueryChange(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === "Escape") {
						event.preventDefault();
						onClose();
					} else if (event.key === "Enter") {
						event.preventDefault();
						if (event.shiftKey) onPrevious();
						else onNext();
					}
				}}
			/>
			<span className="shrink-0 text-2xs tabular-nums text-muted-foreground" aria-live="polite">
				{label}
			</span>
			<Button
				type="button"
				size="icon"
				variant="ghost"
				className="size-6"
				aria-label="上一个匹配"
				disabled={count === 0}
				onClick={onPrevious}
			>
				<ChevronUp className="size-3.5" />
			</Button>
			<Button
				type="button"
				size="icon"
				variant="ghost"
				className="size-6"
				aria-label="下一个匹配"
				disabled={count === 0}
				onClick={onNext}
			>
				<ChevronDown className="size-3.5" />
			</Button>
			<Button
				type="button"
				size="icon"
				variant="ghost"
				className="size-6"
				aria-label="关闭正文查找"
				onClick={onClose}
			>
				<X className="size-3.5" />
			</Button>
		</div>
	);
}
