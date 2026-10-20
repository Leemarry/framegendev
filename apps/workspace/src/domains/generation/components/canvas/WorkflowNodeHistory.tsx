import { useState } from "react";
import { Check, Film, History, ImageIcon, Music2 } from "lucide-react";
import { GenerationModalShell } from "@/domains/documents/components/GenerationModalShell";
import { Button } from "@/shared/components/ui/button";
import { apiResourceURL } from "@/shared/lib/api-base";
import { cn } from "@/shared/lib/utils";
import { CanvasVideoPlayer } from "./CanvasVideoPlayer";
import type { WorkflowCandidate, WorkflowGenerationRun } from "../../lib/workflow-schema-v4";

/** Browse candidates without changing the node until the user confirms a ready preview. */
export function WorkflowNodeHistory({
	label,
	kind,
	candidates,
	runs,
	currentIndex,
	onClose,
	onSelect,
}: {
	label: string;
	kind: "image" | "video" | "audio";
	candidates: readonly WorkflowCandidate[];
	runs: readonly WorkflowGenerationRun[];
	currentIndex: number;
	onClose: () => void;
	onSelect: (index: number) => void;
}) {
	const [picked, setPicked] = useState(() =>
		candidates.length ? Math.max(0, Math.min(currentIndex, candidates.length - 1)) : -1,
	);
	const [readyURL, setReadyURL] = useState<string>();
	const [errorURL, setErrorURL] = useState<string>();
	const selected = candidates[picked];
	const previewURL = selected ? apiResourceURL(selected.url) : undefined;
	const previewLoaded = () => {
		setReadyURL(previewURL);
		setErrorURL(undefined);
	};
	const runOf = (candidate: WorkflowCandidate | undefined) =>
		candidate?.runId ? runs.find((run) => run.id === candidate.runId) : undefined;
	const selectedRun = runOf(selected);
	const MediaIcon = kind === "video" ? Film : kind === "audio" ? Music2 : ImageIcon;
	const fileName = (url: string) => url.split(/[\\/]/).pop() || url;
	return (
		<GenerationModalShell
			open
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
			title={`${label} · 历史记录`}
			titleId="workflow-node-history"
			titleAside={
				<span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
					{candidates.length} 个结果
				</span>
			}
			contentLayerClassName="max-w-[960px]"
			contentClassName="h-[min(700px,calc(100dvh-2rem))] rounded-xl"
		>
			<div
				className="nodrag nopan nowheel flex h-full min-h-0 flex-col"
				onPointerDown={(event) => event.stopPropagation()}
				onDoubleClick={(event) => event.stopPropagation()}
				onKeyDown={(event) => event.stopPropagation()}
			>
				{!candidates.length ? (
					<div className="flex flex-1 flex-col items-center justify-center gap-3 text-muted-foreground">
						<History className="size-9 stroke-1" />
						<p className="text-sm">暂无历史记录</p>
					</div>
				) : (
					<div className="grid min-h-0 flex-1 grid-cols-[232px_minmax(0,1fr)] max-sm:grid-cols-1 max-sm:grid-rows-[128px_minmax(0,1fr)]">
						<aside className="flex min-h-0 min-w-0 flex-col border-r border-border bg-muted/20 max-sm:border-b max-sm:border-r-0">
							<div className="flex shrink-0 items-center justify-between px-4 py-3 text-xs text-muted-foreground">
								<span>生成结果</span>
								<span>点选预览</span>
							</div>
							<ul
								aria-label="历史记录列表"
								className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-2 max-sm:flex max-sm:gap-2 max-sm:space-y-0 max-sm:overflow-x-auto"
							>
								{candidates.map((candidate, index) => {
									const run = runOf(candidate);
									return (
										<li key={`${candidate.url}-${index}`} className="max-sm:w-52 max-sm:shrink-0">
											<button
												type="button"
												aria-label={`预览候选 ${index + 1}`}
												aria-pressed={picked === index}
												title={run?.prompt || fileName(candidate.url)}
												onClick={() => {
													setPicked(index);
												}}
												className={cn(
													"flex w-full items-center gap-3 rounded-lg border p-2.5 text-left transition-colors",
													picked === index
														? "border-primary/40 bg-primary/10"
														: "border-transparent hover:bg-muted",
												)}
											>
												<span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-md border border-border/60 bg-card text-muted-foreground">
													{kind === "image" ? (
														<img
															src={apiResourceURL(candidate.url)}
															alt=""
															loading="lazy"
															className="size-full object-cover"
														/>
													) : (
														<MediaIcon className="size-5 stroke-1.5" />
													)}
												</span>
												<span className="min-w-0 flex-1">
													<span className="flex items-center justify-between gap-1 text-xs font-medium">
														<span>候选 {index + 1}</span>
														{index === currentIndex && (
															<Check className="size-3.5 text-primary" aria-label="最终结果" />
														)}
													</span>
													<span className="mt-1 block truncate text-[11px] text-muted-foreground">
														{run?.prompt || "未记录提示词"}
													</span>
													{candidate.attempt ? (
														<span className="mt-1 block text-[10px] text-muted-foreground">
															第 {candidate.attempt} 次
														</span>
													) : null}
												</span>
											</button>
										</li>
									);
								})}
							</ul>
						</aside>
						<section
							aria-label="历史结果预览"
							className="flex min-h-0 min-w-0 flex-col gap-3 p-4 max-sm:gap-2 max-sm:p-3"
						>
							<div className="flex shrink-0 items-center justify-between gap-2 text-xs">
								<span className="font-medium">候选 {picked + 1}</span>
								{picked === currentIndex ? (
									<span className="flex items-center gap-1 text-primary">
										<Check className="size-3" />
										最终结果
									</span>
								) : (
									<span className="text-muted-foreground">预览中</span>
								)}
							</div>
							<div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg border border-border/60 bg-muted/40">
								{previewURL &&
									(kind === "video" ? (
										<CanvasVideoPlayer
											src={previewURL}
											compact
											controlsVisible
											label="历史视频预览"
											onReadyChange={(ready) => setReadyURL(ready ? previewURL : undefined)}
										/>
									) : kind === "image" ? (
										<img
											src={previewURL}
											alt="历史图片预览"
											className="size-full object-contain"
											onLoad={previewLoaded}
											onError={() => {
												setErrorURL(previewURL);
												setReadyURL(undefined);
											}}
										/>
									) : (
										<audio
											src={previewURL}
											controls
											preload="auto"
											aria-label="历史音频预览"
											className="w-full px-4"
											onLoadedData={previewLoaded}
											onError={() => {
												setErrorURL(previewURL);
												setReadyURL(undefined);
											}}
										/>
									))}
								{previewURL && errorURL === previewURL && (
									<p
										role="alert"
										className="absolute rounded bg-background/90 px-3 py-2 text-xs text-error-foreground"
									>
										预览加载失败，请重新选择后重试
									</p>
								)}
							</div>
							<div
								className="h-32 shrink-0 overflow-y-auto rounded-lg border border-border/60 bg-muted/20 p-3 text-xs max-sm:h-24"
								aria-label="生成详情"
							>
								<p className="mb-1.5 text-[11px] text-muted-foreground">提示词</p>
								<p className="whitespace-pre-wrap break-words leading-relaxed">
									{selectedRun?.prompt || "此记录未保存提示词"}
								</p>
								{selectedRun?.modelId && (
									<p className="mt-2 break-all text-[11px] text-muted-foreground">
										模型 · {selectedRun.modelId}
									</p>
								)}
								{!!selectedRun?.references.length && (
									<div className="mt-2 flex flex-wrap items-center gap-1.5">
										<span className="text-[11px] text-muted-foreground">
											引用 {selectedRun.references.length}
										</span>
										{selectedRun.references.map((reference, index) => (
											<span
												key={`${reference.url}-${index}`}
												title={reference.label ?? fileName(reference.url)}
												className="flex max-w-full items-center gap-1 rounded border border-border bg-card px-1.5 py-1 text-[11px] text-muted-foreground"
											>
												{reference.dataType === "IMAGE" ? (
													<img
														src={apiResourceURL(reference.url)}
														alt=""
														className="size-5 rounded-sm object-cover"
													/>
												) : reference.dataType === "VIDEO" ? (
													<Film className="size-3.5 shrink-0" />
												) : (
													<Music2 className="size-3.5 shrink-0" />
												)}
												<span className="truncate">
													{reference.label ?? fileName(reference.url)}
												</span>
											</span>
										))}
									</div>
								)}
							</div>
						</section>
					</div>
				)}
				<footer className="flex shrink-0 items-center justify-between gap-3 border-t border-border px-4 py-3">
					<span className="text-xs text-muted-foreground max-sm:hidden">
						{selected ? `正在查看 ${picked + 1} / ${candidates.length}` : "生成后可在这里查看结果"}
					</span>
					<div className="ml-auto flex gap-2">
						<Button size="sm" variant="outline" onClick={onClose}>
							关闭
						</Button>
						<Button
							size="sm"
							disabled={
								!selected ||
								picked === currentIndex ||
								readyURL !== previewURL ||
								errorURL === previewURL
							}
							onClick={() => {
								onSelect(picked);
								onClose();
							}}
						>
							设为最终结果
						</Button>
					</div>
				</footer>
			</div>
		</GenerationModalShell>
	);
}
