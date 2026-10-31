import { Film, ImageIcon } from "lucide-react";
import type React from "react";
import { cn } from "@/shared/lib/utils";

export const GenerationTargetRail: React.FC<{
	kind: "image" | "video";
	targets: Array<{ id: string; title: string; thumbnailUrl?: string }>;
	activeId?: string;
	onSelect?: (id: string) => void;
}> = ({ kind, targets, activeId, onSelect }) => {
	const EmptyIcon = kind === "image" ? ImageIcon : Film;
	return (
		<div
			role="region"
			aria-label="生成素材"
			data-testid="media-generation-target-rail"
			className="space-y-1.5 p-2"
		>
			{targets.map((target) => (
				<button
					key={target.id}
					type="button"
					aria-label={`切换到素材：${target.title}`}
					aria-current={target.id === activeId ? "true" : undefined}
					onClick={() => onSelect?.(target.id)}
					className={cn(
						"group flex h-[4.5rem] w-full items-center gap-3 overflow-hidden rounded-lg border px-2.5 py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring",
						target.id === activeId
							? "border-primary/70 bg-primary/5 font-semibold ring-1 ring-inset ring-primary/50"
							: "border-border/80 hover:border-border hover:bg-muted/60",
					)}
				>
					<span
						className="line-clamp-2 min-w-0 flex-1 break-words text-[13px] leading-5"
						title={target.title}
					>
						{target.title}
					</span>
					<span className="relative flex h-12 w-20 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border/60 bg-muted">
						{target.thumbnailUrl ? (
							<img
								alt=""
								src={target.thumbnailUrl}
								decoding="async"
								loading="lazy"
								className="size-full object-contain"
							/>
						) : (
							<EmptyIcon className="size-5 text-muted-foreground" aria-hidden="true" />
						)}
					</span>
				</button>
			))}
		</div>
	);
};
