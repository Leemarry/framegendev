import { AlertCircle, Check, Film, ImageIcon, Loader2 } from "lucide-react";
import type React from "react";
import { cn } from "@/shared/lib/utils";

export type GenerationTargetRailStatus = "done" | "error" | "optimizing";

/** 这个角色当下的生成活动：外面在跑、跑失败或被取消，侧栏缩略图都要说清楚。 */
export type GenerationTargetRailGeneration = "canceled" | "failed" | "generating";

export const GenerationTargetRail: React.FC<{
	kind: "image" | "video";
	targets: Array<{
		id: string;
		/** 后台任务状态：切到别的角色后，卡片上仍然能看到这条任务在跑。 */
		status?: GenerationTargetRailStatus;
		/** 生成活动：批量在外面跑的时候，不用点进去也能看到「生成中」。 */
		generation?: GenerationTargetRailGeneration;
		thumbnailUrl?: string;
		title: string;
	}>;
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
			{targets.map((target) => {
				const generating = target.generation === "generating" || target.status === "optimizing";
				return (
					<button
						key={target.id}
						type="button"
						aria-label={`切换到素材：${target.title}`}
						aria-current={target.id === activeId ? "true" : undefined}
						data-generation={target.generation}
						data-status={target.status}
						onClick={() => onSelect?.(target.id)}
						className={cn(
							"group flex h-[4.5rem] w-full items-center gap-3 overflow-hidden rounded-lg border px-2.5 py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring",
							target.id === activeId
								? "border-primary/70 bg-primary/5 font-semibold ring-1 ring-inset ring-primary/50"
								: "border-border/80 hover:border-border hover:bg-muted/60",
						)}
					>
						<span className="flex min-w-0 flex-1 flex-col gap-1">
							<span
								className="line-clamp-2 min-w-0 break-words text-[13px] leading-5"
								title={target.title}
							>
								{target.title}
							</span>
							{target.generation ? (
								<TargetGenerationLabel generation={target.generation} />
							) : target.status ? (
								<TargetStatusLabel status={target.status} />
							) : null}
						</span>
						<span className="relative flex h-12 w-20 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border/60 bg-muted">
							{target.thumbnailUrl ? (
								<img
									alt=""
									src={target.thumbnailUrl}
									decoding="async"
									loading="lazy"
									className={cn(
										"size-full object-contain",
										target.generation === "generating" && "opacity-40",
									)}
								/>
							) : (
								<EmptyIcon
									className={cn(
										"size-5 text-muted-foreground",
										target.generation === "generating" && "opacity-40",
									)}
									aria-hidden="true"
								/>
							)}
							{generating ? (
								<span className="absolute inset-0 flex items-center justify-center bg-background/70">
									<Loader2 className="size-4 animate-spin text-primary" />
								</span>
							) : null}
							{target.status === "done" ? (
								<span className="absolute right-1 top-1 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
									<Check className="size-3" />
								</span>
							) : null}
							{target.status === "error" || target.generation === "failed" ? (
								<span className="absolute right-1 top-1 flex size-4 items-center justify-center rounded-full bg-destructive text-destructive-foreground">
									<AlertCircle className="size-3" />
								</span>
							) : null}
						</span>
					</button>
				);
			})}
		</div>
	);
};

const TargetGenerationLabel: React.FC<{ generation: GenerationTargetRailGeneration }> = ({
	generation,
}) => {
	const copy = {
		canceled: { label: "已取消", tone: "text-muted-foreground" },
		failed: { label: "生成失败", tone: "text-destructive" },
		generating: { label: "生成中", tone: "text-info-foreground" },
	} as const;
	const { label, tone } = copy[generation];
	return (
		<span className={cn("flex items-center gap-1 text-2xs font-semibold", tone)}>
			{generation === "generating" ? <Loader2 className="size-3 animate-spin" /> : null}
			{label}
		</span>
	);
};

const TargetStatusLabel: React.FC<{ status: GenerationTargetRailStatus }> = ({ status }) => {
	const copy = {
		done: { label: "已优化", tone: "text-success-foreground" },
		error: { label: "优化失败", tone: "text-destructive" },
		optimizing: { label: "优化中", tone: "text-primary" },
	} as const;
	const { label, tone } = copy[status];
	return (
		<span className={cn("flex items-center gap-1 text-2xs font-semibold", tone)}>
			{status === "optimizing" ? <Loader2 className="size-3 animate-spin" /> : null}
			{label}
		</span>
	);
};
