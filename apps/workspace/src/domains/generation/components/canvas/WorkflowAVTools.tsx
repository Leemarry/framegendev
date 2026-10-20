import * as Dialog from "@radix-ui/react-dialog";
import { LoaderCircle, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { nodeTools } from "@/domains/generation/lib/workflow-node-capabilities";
import { uploadMediaAsset, type MediaAsset } from "@/domains/workspace/api/media";
import { Button } from "@/shared/components/ui/button";
import { DialogClose } from "@/shared/components/ui/dialog-dismiss";
import { dialogOverlayMotion } from "@/shared/components/ui/dialog-motion";
import { Input } from "@/shared/components/ui/input";
import http from "@/shared/lib/http";
import { errorMessage } from "@/shared/lib/error-message";
import { cn } from "@/shared/lib/utils";
import { WorkflowVideoSegmentStrip } from "./WorkflowVideoSegmentStrip";
import { WorkflowVideoTrack } from "./WorkflowVideoTrack";

export type AVAction = "speed" | "trim" | "extractAudio" | "separate";

/** 一个待截取的片段；一个视频可以要好几段。 */
export interface TrimSegment {
	id: string;
	start: number;
	end: number;
}

/**
 * 结果按操作命名，便于在同一素材的多个产物之间区分。
 *
 * 截取片段带 `segment` 时用官方的「起始–结束 秒」命名：一次截多段时
 * 三段都叫「… · 截取片段」就分不清谁是谁了。
 */
export function processedAssetLabel(
	action: AVAction,
	label: string,
	speed: number,
	kind: string,
	segment?: Pick<TrimSegment, "start" | "end">,
): string {
	if (action === "speed") return `${label} · ${speed.toFixed(2)}×`;
	if (action === "trim")
		return segment
			? `${label} · ${segment.start.toFixed(2)}–${segment.end.toFixed(2)} 秒`
			: `${label} · 截取片段`;
	return kind === "audio" ? `${label} · 音轨` : `${label} · 静音视频`;
}

const segmentId = () => `segment-${Math.random().toString(36).slice(2, 8)}`;

/**
 * 新片段的默认区间：接在最后一个片段之后，而不是再复制一份整段。
 *
 * 如果每条新片段都默认覆盖全片，右侧三条胶片带会长得一模一样，
 * 用户仍旧记不住哪条是哪一段——那就白做了。
 */
export function nextSegmentRange(
	segments: Pick<TrimSegment, "start" | "end">[],
	duration: number,
): Pick<TrimSegment, "start" | "end"> {
	if (!(duration > 0)) return { start: 0, end: 0 };
	if (!segments.length) return { start: 0, end: duration };
	const gap = Math.min(0.5, duration / 20);
	const lastEnd = segments.reduce((furthest, segment) => Math.max(furthest, segment.end), 0);
	const start = lastEnd + gap;
	if (start < duration - gap) return { start, end: duration };
	// 已经排到片尾：退到最后四分之一，用户再拖到想要的位置。
	const tail = Math.max(0.2, Math.min(duration, duration * 0.25));
	return { start: Math.max(0, duration - tail), end: duration };
}

export function WorkflowAVTools({
	action,
	src,
	assetId,
	label,
	projectId,
	onAssets,
	onClose,
}: {
	action: AVAction;
	src: string;
	assetId?: string;
	label: string;
	projectId: string;
	onAssets: (assets: MediaAsset[]) => void;
	onClose: () => void;
}) {
	const [speed, setSpeed] = useState(1);
	const [currentTime, setCurrentTime] = useState(0);
	const [segments, setSegments] = useState<TrimSegment[]>([]);
	const [activeIndex, setActiveIndex] = useState(0);
	const [duration, setDuration] = useState(0);
	const [busy, setBusy] = useState(false),
		[cancelling, setCancelling] = useState(false),
		[error, setError] = useState(""),
		[status, setStatus] = useState("");
	const controller = useRef<AbortController | null>(null);
	const video = useRef<HTMLVideoElement>(null);
	const mounted = useRef(true);
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			controller.current?.abort();
		};
	}, []);
	const activeSegment = segments[activeIndex] ?? segments[0];
	const start = activeSegment?.start ?? 0;
	const end = activeSegment?.end ?? 0;
	const segmentValid = (segment: TrimSegment) =>
		Number.isFinite(segment.start) &&
		Number.isFinite(segment.end) &&
		segment.start >= 0 &&
		segment.end > segment.start &&
		segment.end <= duration;
	const valid =
		action === "speed"
			? Number.isFinite(speed) && speed >= 0.1 && speed <= 4
			: action !== "trim" || (segments.length > 0 && segments.every(segmentValid));
	const updateSegment = (index: number, patch: Partial<TrimSegment>) =>
		setSegments((current) =>
			current.map((segment, position) => (position === index ? { ...segment, ...patch } : segment)),
		);
	const addSegment = () => {
		const range = nextSegmentRange(segments, duration);
		setSegments((current) => [...current, { id: segmentId(), ...range }]);
		setActiveIndex(segments.length);
	};
	const removeSegment = (index: number) => {
		setSegments((current) => current.filter((_, position) => position !== index));
		setActiveIndex((current) => (current > 0 && current >= index ? current - 1 : current));
	};
	/** 切到某一段时把预览跳到它的起点，省得用户还要自己找那段在第几秒。 */
	const selectSegment = (index: number) => {
		setActiveIndex(index);
		const segment = segments[index];
		if (segment && video.current) video.current.currentTime = segment.start;
	};
	const run = async () => {
		if (controller.current || !valid) return;
		const abort = new AbortController();
		controller.current = abort;
		setBusy(true);
		setCancelling(false);
		setError("");
		video.current?.pause();
		const saved: MediaAsset[] = [];
		try {
			let id = assetId;
			if (!id) {
				setStatus("正在将源素材加入项目素材库…");
				const response = await fetch(src, { signal: abort.signal });
				if (!response.ok) throw new Error("源素材无法读取");
				const blob = await response.blob();
				abort.signal.throwIfAborted();
				const source = await uploadMediaAsset(
					new File([blob], `${label}.${action === "speed" ? "m4a" : "mp4"}`, { type: blob.type }),
					projectId,
				);
				id = source.id;
			}
			// 截取片段按片段列表逐段调用（后端一次只处理一段），每段产出独立素材与节点。
			const batches: (Pick<TrimSegment, "start" | "end"> | undefined)[] =
				action === "trim"
					? segments.map(({ start: from, end: to }) => ({ start: from, end: to }))
					: [undefined];
			for (const [index, batch] of batches.entries()) {
				abort.signal.throwIfAborted();
				for (const operation of action === "separate" ? ["extractAudio", "mute"] : [action]) {
					abort.signal.throwIfAborted();
					setStatus(
						batch
							? `正在截取第 ${index + 1} / ${batches.length} 段…`
							: operation === "speed"
								? "正在保持音高变速…"
								: operation === "mute"
									? "正在生成静音视频…"
									: "正在提取音轨…",
					);
					const response = await http.post<MediaAsset>(
						`/projects/${encodeURIComponent(projectId)}/media-assets/${encodeURIComponent(id)}/process`,
						{ action: operation, speed, start: batch?.start ?? 0, end: batch?.end ?? 0 },
						{ signal: abort.signal, timeout: 610000 },
					);
					abort.signal.throwIfAborted();
					saved.push({
						...response.data,
						filename: processedAssetLabel(action, label, speed, response.data.kind, batch),
					});
				}
			}
			if (mounted.current) {
				if (action === "separate") saved.reverse();
				onAssets(saved);
				onClose();
			}
		} catch (failure) {
			if (mounted.current) {
				if (saved.length) onAssets(saved);
				if (abort.signal.aborted) onClose();
				else
					setError(
						`${saved.length ? `已保存 ${saved.length} 个结果；` : ""}${errorMessage(failure)}`,
					);
			}
		} finally {
			controller.current = null;
			if (mounted.current) {
				setBusy(false);
				setCancelling(false);
				setStatus("");
			}
		}
	};
	const runRef = useRef(run);
	runRef.current = run;
	useEffect(() => {
		if (action !== "extractAudio" && action !== "separate") return;
		// StrictMode 会重放 effect；清理尚未开始的任务，避免取消真实请求后无法重启。
		const timer = window.setTimeout(() => void runRef.current(), 0);
		return () => window.clearTimeout(timer);
	}, [action]);
	const hint =
		action === "separate"
			? "生成静音视频和音频两个节点，保留原视频。"
			: action === "speed"
				? `音高保持不变；结果保存为 AAC 音频并命名为「${label} · ${Number.isFinite(speed) ? speed.toFixed(2) : "1.00"}×」。`
				: action === "extractAudio"
					? "提取音轨并生成音频节点，保留原视频。"
					: valid
						? segments.length > 1
							? `将生成 ${segments.length} 个新视频节点，原视频会保留。`
							: "截取后生成新视频节点，原视频会保留。"
						: "请选择有效的起止时间。";
	return (
		<Dialog.Root
			open
			onOpenChange={(open) => {
				if (!open && !busy) onClose();
			}}
		>
			<Dialog.Portal>
				<Dialog.Overlay
					className={cn("fixed inset-0 z-50 bg-foreground/30", dialogOverlayMotion)}
				/>
				<Dialog.Content
					aria-describedby="workflow-av-hint"
					className={cn(
						"nodrag nopan nowheel fixed left-1/2 z-50 flex w-[calc(100vw-24px)] -translate-x-1/2 flex-col overflow-y-auto rounded-lg border border-border bg-card p-4 text-card-foreground shadow-xl outline-none",
						action === "trim"
							? "top-[6vh] max-h-[calc(94vh-12px)] max-w-[760px]"
							: "top-[15vh] max-h-[calc(85vh-12px)] max-w-[520px]",
					)}
					onPointerDown={(event) => event.stopPropagation()}
					onMouseDown={(event) => event.stopPropagation()}
					onDoubleClick={(event) => event.stopPropagation()}
					onKeyDown={(event) => event.stopPropagation()}
					onEscapeKeyDown={(event) => {
						if (busy) event.preventDefault();
					}}
					onInteractOutside={(event) => {
						if (busy) event.preventDefault();
					}}
				>
					<header className="flex shrink-0 items-center justify-between pb-4">
						<Dialog.Title className="text-lg font-normal">{nodeTools[action].label}</Dialog.Title>
						{!busy && (
							<DialogClose asChild>
								<Button variant="ghost" size="icon" className="size-7" aria-label="关闭弹窗">
									<X className="size-4" />
								</Button>
							</DialogClose>
						)}
					</header>
					<div className="shrink-0 space-y-4">
						{/*
						 * 只保留截取片段的预览。提取音轨 / 分离音视频在官方是「点开即执行」，
						 * 弹窗里只有一行说明，没有预览，也没有确认步骤。
						 */}
						{action === "trim" && (
							<video
								ref={video}
								src={src}
								controls
								playsInline
								className="mx-auto block max-h-[min(30vh,300px)] w-full rounded-lg bg-muted object-contain"
								aria-label="视频截取预览"
								onLoadedMetadata={(event) => {
									const value = event.currentTarget.duration;
									if (!Number.isFinite(value)) return;
									setDuration(value);
									setSegments((current) =>
										current.length ? current : [{ id: segmentId(), start: 0, end: value }],
									);
								}}
								onPlay={(event) => {
									if (
										event.currentTarget.currentTime < start ||
										event.currentTarget.currentTime >= end
									)
										event.currentTarget.currentTime = start;
								}}
								onTimeUpdate={(event) => {
									setCurrentTime(event.currentTarget.currentTime);
									if (!event.currentTarget.paused && event.currentTarget.currentTime >= end) {
										event.currentTarget.pause();
										event.currentTarget.currentTime = end;
									}
								}}
								onError={() => setError("视频预览无法加载")}
							/>
						)}
						<fieldset disabled={busy} className="space-y-4">
							{action === "speed" && (
								<label className="block space-y-2 text-sm">
									播放速度（0.1–4 倍，音高保持不变）
									<Input
										aria-label="音频速度"
										type="number"
										min={0.1}
										max={4}
										step={0.1}
										value={speed}
										onChange={(event) => setSpeed(event.target.valueAsNumber)}
									/>
									<input
										aria-label="音频速度滑块"
										type="range"
										className="w-full"
										min={0.1}
										max={4}
										step={0.1}
										value={Number.isFinite(speed) ? speed : 1}
										onChange={(event) => setSpeed(event.target.valueAsNumber)}
									/>
								</label>
							)}
							{action === "trim" && (
								<>
									<WorkflowVideoTrack
										src={src}
										duration={duration}
										start={start}
										end={end}
										currentTime={currentTime}
										disabled={busy}
										onSeek={(time) => {
											if (video.current) video.current.currentTime = time;
										}}
										onBoundary={(edge, time) => {
											updateSegment(activeIndex, { [edge]: time });
											if (video.current) {
												video.current.pause();
												video.current.currentTime = time;
											}
										}}
									/>
									{/* 官方只有起止数字输入，没有每条边界一条滑块。 */}
									<div className="space-y-2">
										<p className="text-xs text-muted-foreground">
											点「片段 N」切换，上方时间轴拖动的就是当前片段。
										</p>
										{segments.map((segment, index) => {
											const active = index === activeIndex;
											return (
												<div
													key={segment.id}
													onClick={() => selectSegment(index)}
													className={cn(
														"flex flex-wrap items-center gap-3 rounded-md border p-2",
														active ? "border-primary bg-muted/40" : "border-border",
													)}
												>
													<button
														type="button"
														className="shrink-0 text-xs font-medium text-foreground underline-offset-2 hover:underline"
														aria-pressed={active}
														onClick={() => selectSegment(index)}
													>
														片段 {index + 1}
													</button>
													{(["start", "end"] as const).map((boundary) => (
														<label
															key={boundary}
															className="flex items-center gap-2 text-xs text-muted-foreground"
														>
															<span>{boundary === "start" ? "开始" : "结束"}</span>
															<Input
																aria-label={`片段 ${index + 1} ${boundary === "start" ? "开始时间" : "结束时间"}`}
																type="number"
																className="h-8 w-20"
																min={0}
																max={duration}
																step={0.01}
																value={boundary === "start" ? segment.start : segment.end}
																onChange={(event) =>
																	updateSegment(index, { [boundary]: event.target.valueAsNumber })
																}
															/>
															<span>秒</span>
														</label>
													))}
													<span className="text-xs text-muted-foreground">
														时长{" "}
														{segmentValid(segment) ? (segment.end - segment.start).toFixed(2) : "—"}{" "}
														秒
													</span>
													<WorkflowVideoSegmentStrip
														className="ml-auto"
														src={src}
														start={segment.start}
														end={segment.end}
													/>
													<Button
														type="button"
														variant="ghost"
														size="icon"
														className="size-7"
														aria-label={`删除片段 ${index + 1}`}
														disabled={segments.length <= 1}
														onClick={() => removeSegment(index)}
													>
														<X className="size-3.5" />
													</Button>
												</div>
											);
										})}
										<Button
											type="button"
											variant="outline"
											size="sm"
											className="h-8 gap-1 text-xs"
											onClick={addSegment}
										>
											<Plus className="size-3.5" />
											添加片段
										</Button>
									</div>
								</>
							)}
						</fieldset>
						<Dialog.Description
							id="workflow-av-hint"
							className="my-4 text-[13px] text-muted-foreground"
						>
							{hint}
						</Dialog.Description>
						{busy && (
							<div role="status" aria-live="polite" className="space-y-2">
								<div className="h-1 overflow-hidden rounded-full bg-primary/15">
									<div className="h-full w-full animate-pulse bg-primary/60" />
								</div>
								<p className="text-xs text-muted-foreground">
									{cancelling ? "正在取消处理…" : status}
								</p>
							</div>
						)}
						{error && (
							<p role="alert" className="text-sm text-error-foreground">
								{error}
							</p>
						)}
					</div>
					<footer className="mt-5 flex shrink-0 flex-wrap items-center justify-end gap-3">
						<Button
							variant="outline"
							size="sm"
							disabled={cancelling}
							onClick={() => {
								if (busy) {
									setCancelling(true);
									controller.current?.abort();
								} else onClose();
							}}
						>
							{busy ? "取消处理" : "取消"}
						</Button>
						<Button size="sm" disabled={!valid || busy} onClick={() => void run()}>
							{busy && <LoaderCircle className="size-3.5 animate-spin" aria-hidden />}
							{nodeTools[action].label}
						</Button>
					</footer>
				</Dialog.Content>
			</Dialog.Portal>
		</Dialog.Root>
	);
}
