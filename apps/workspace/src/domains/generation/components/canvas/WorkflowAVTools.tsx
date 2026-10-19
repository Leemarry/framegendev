import { useEffect, useRef, useState } from "react";
import { GenerationModalShell } from "@/domains/documents/components/GenerationModalShell";
import { uploadMediaAsset, type MediaAsset } from "@/domains/workspace/api/media";
import http from "@/shared/lib/http";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { WorkflowVideoTrack } from "./WorkflowVideoTrack";

export type AVAction = "speed" | "trim" | "extractAudio" | "separate";
const labels = {
	speed: "保持音高变速",
	trim: "截取片段",
	extractAudio: "提取音轨",
	separate: "分离音视频",
};

/** 结果按操作命名，便于在同一素材的多个产物之间区分。 */
export function processedAssetLabel(
	action: AVAction,
	label: string,
	speed: number,
	kind: string,
): string {
	if (action === "speed") return `${label} · ${speed.toFixed(2)}×`;
	if (action === "trim") return `${label} · 截取片段`;
	return kind === "audio" ? `${label} · 音轨` : `${label} · 静音视频`;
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
	const [start, setStart] = useState(0),
		[end, setEnd] = useState(0),
		[duration, setDuration] = useState(0);
	const [busy, setBusy] = useState(false),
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
	const valid =
		action === "speed"
			? Number.isFinite(speed) && speed >= 0.1 && speed <= 4
			: action !== "trim" ||
				(Number.isFinite(start) &&
					Number.isFinite(end) &&
					start >= 0 &&
					end > start &&
					end <= duration);
	const run = async () => {
		const abort = new AbortController();
		controller.current = abort;
		setBusy(true);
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
			for (const operation of action === "separate" ? ["extractAudio", "mute"] : [action]) {
				abort.signal.throwIfAborted();
				setStatus(
					operation === "speed"
						? "正在保持音高变速…"
						: operation === "mute"
							? "正在生成静音视频…"
							: operation === "extractAudio"
								? "正在提取音轨…"
								: "正在截取片段…",
				);
				const response = await http.post<MediaAsset>(
					`/projects/${encodeURIComponent(projectId)}/media-assets/${encodeURIComponent(id)}/process`,
					{ action: operation, speed, start, end },
					{ signal: abort.signal, timeout: 610000 },
				);
				saved.push(response.data);
			}
			if (mounted.current) {
				onAssets(
					saved.map((asset) => ({
						...asset,
						filename: processedAssetLabel(action, label, speed, asset.kind),
					})),
				);
				onClose();
			}
		} catch (failure) {
			if (mounted.current) {
				if (saved.length) onAssets(saved);
				setError(
					`${saved.length ? `已保存 ${saved.length} 个结果；` : ""}${abort.signal.aborted ? "处理已取消" : failure instanceof Error ? failure.message : String(failure)}`,
				);
			}
		} finally {
			if (mounted.current) {
				setBusy(false);
				setStatus("");
			}
		}
	};
	return (
		<GenerationModalShell
			open
			title={labels[action]}
			titleId="workflow-av-tools"
			onOpenChange={(open) => {
				if (!open && !busy) onClose();
			}}
		>
			<div
				className="nodrag nopan nowheel space-y-4 overflow-auto p-6"
				onKeyDown={(event) => event.stopPropagation()}
			>
				{action === "trim" && (
					<video
						ref={video}
						src={src}
						controls
						playsInline
						className="max-h-80 w-full bg-muted"
						aria-label="视频截取预览"
						onLoadedMetadata={(event) => {
							const value = event.currentTarget.duration;
							if (Number.isFinite(value)) {
								setDuration(value);
								setEnd(value);
							}
						}}
						onPlay={(event) => {
							if (event.currentTarget.currentTime < start || event.currentTarget.currentTime >= end)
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
									(edge === "start" ? setStart : setEnd)(time);
									if (video.current) {
										video.current.pause();
										video.current.currentTime = time;
									}
								}}
							/>
							{(["start", "end"] as const).map((boundary) => (
								<label key={boundary} className="block space-y-2 text-sm">
									{boundary === "start" ? "开始时间" : "结束时间"}（秒）
									<Input
										aria-label={boundary === "start" ? "片段开始时间" : "片段结束时间"}
										type="number"
										min={0}
										max={duration}
										step={0.01}
										value={boundary === "start" ? start : end}
										onChange={(event) =>
											(boundary === "start" ? setStart : setEnd)(event.target.valueAsNumber)
										}
									/>
									<input
										aria-label={boundary === "start" ? "开始时间滑块" : "结束时间滑块"}
										type="range"
										className="w-full"
										min={0}
										max={duration || 1}
										step={0.01}
										value={boundary === "start" ? start : end}
										onChange={(event) => {
											const value = event.target.valueAsNumber;
											(boundary === "start" ? setStart : setEnd)(value);
											if (video.current) video.current.currentTime = value;
										}}
									/>
								</label>
							))}
							<p className="text-sm">保留时长：{valid ? (end - start).toFixed(2) : "—"} 秒</p>
						</>
					)}
					<p className="text-sm text-muted-foreground">
						{action === "separate"
							? "分别生成音频和静音视频节点，各保存为独立新节点。"
							: action === "speed"
								? `音高保持不变；结果保存为 AAC 音频并命名为「${label} · ${Number.isFinite(speed) ? speed.toFixed(2) : "1.00"}×」。`
								: action === "extractAudio"
									? "结果保存为 AAC 音频并创建新节点。"
									: "按帧精度重编码截取，结果保存为新视频节点。"}
						原素材保留。
					</p>
					<Button disabled={!valid} onClick={() => void run()}>
						{labels[action]}
					</Button>
				</fieldset>
				{busy && (
					<div role="status" className="flex items-center gap-3">
						{status}
						<Button variant="outline" onClick={() => controller.current?.abort()}>
							取消处理
						</Button>
					</div>
				)}
				{error && (
					<p role="alert" className="text-error-foreground">
						{error}
					</p>
				)}
			</div>
		</GenerationModalShell>
	);
}
