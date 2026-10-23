import * as Dialog from "@radix-ui/react-dialog";
import { Camera, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { uploadMediaAsset } from "@/domains/workspace/api/media";
import type { MediaAsset } from "@/domains/workspace/api/media";
import { captureVideoFrame } from "@/shared/lib/video-frame";

interface FrameCaptureDialogProps {
	open: boolean;
	src: string;
	title?: string;
	projectId?: string;
	initialTime?: number;
	onClose: () => void;
	onCaptured?: (asset: MediaAsset) => void;
}

const formatTime = (seconds: number) => {
	if (!Number.isFinite(seconds) || seconds < 0) return "0.00";
	const minutes = Math.floor(seconds / 60);
	const rest = seconds % 60;
	return minutes > 0 ? `${minutes}:${rest.toFixed(2).padStart(5, "0")}` : rest.toFixed(2);
};

/** 视频截帧对话框；episode 时间轴和生成历史共用。 */
export function FrameCaptureDialog({
	open,
	src,
	title,
	projectId,
	initialTime = 0,
	onClose,
	onCaptured,
}: FrameCaptureDialogProps) {
	const videoRef = useRef<HTMLVideoElement>(null);
	const [time, setTime] = useState(initialTime);
	const [duration, setDuration] = useState(0);
	const [playing, setPlaying] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [manual, setManual] = useState("");

	useEffect(() => {
		if (!open) return;
		setTime(initialTime);
		setDuration(0);
		setPlaying(false);
		setError("");
		setManual("");
	}, [open, src]);

	const seek = (seconds: number) => {
		const video = videoRef.current;
		if (!video) return;
		const limit = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : seconds;
		const next = Math.min(Math.max(0, seconds), Math.max(0, limit - 0.001));
		video.currentTime = next;
		setTime(next);
	};

	useEffect(() => {
		if (!open || !videoRef.current || videoRef.current.readyState < 1) return;
		seek(initialTime);
	}, [open, src]);

	const toggle = () => {
		const video = videoRef.current;
		if (!video) return;
		if (video.paused) {
			void video.play().then(
				() => setPlaying(true),
				() => setError("视频无法播放"),
			);
		} else {
			video.pause();
			setPlaying(false);
		}
	};

	const capture = async (label: string) => {
		if (!src || busy) return;
		setBusy(true);
		setError("");
		try {
			const blob = await captureVideoFrame(src, time);
			const filename = `${title || "视频"} · ${label}.png`;
			const asset = await uploadMediaAsset(
				new File([blob], filename, { type: "image/png" }),
				projectId,
			);
			toast.success("已保存到素材库", { description: asset.filename });
			onCaptured?.(asset);
			onClose();
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "截帧失败，请重试");
		} finally {
			setBusy(false);
		}
	};

	return (
		<Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
			<Dialog.Portal>
				<Dialog.Overlay className="fixed inset-0 z-50 bg-foreground/50" />
				<Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex w-[min(760px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-lg border border-border bg-popover p-4 text-popover-foreground shadow-xl">
					<div>
						<Dialog.Title className="text-sm font-semibold">截帧</Dialog.Title>
						<Dialog.Description className="mt-1 text-xs text-muted-foreground">
							{title ? `从「${title}」选择一帧保存到素材库。` : "选择一帧保存到素材库。"}
						</Dialog.Description>
					</div>
					<div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-md bg-muted">
						<video
							ref={videoRef}
							src={src}
							className="max-h-[52vh] max-w-full"
							playsInline
							crossOrigin="anonymous"
							preload="metadata"
							aria-label="截帧预览"
							onLoadedMetadata={(event) => {
								setDuration(
									Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0,
								);
								seek(initialTime);
							}}
							onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
							onEnded={() => setPlaying(false)}
							onError={() => setError("视频无法读取或解码")}
						/>
					</div>
					<div className="flex items-center gap-2">
						<span className="w-16 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
							{formatTime(time)}
						</span>
						<input
							type="range"
							aria-label="截帧时间"
							className="h-1.5 flex-1 cursor-pointer accent-primary"
							min={0}
							max={Math.max(duration, 0.01)}
							step={1 / 30}
							value={Math.min(time, Math.max(duration, 0.01))}
							onChange={(event) => seek(event.target.valueAsNumber)}
						/>
						<span className="w-16 shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
							{formatTime(duration)}
						</span>
					</div>
					<div className="flex flex-wrap items-center gap-1.5">
						<Button variant="ghost" size="sm" disabled={busy} onClick={() => seek(0)}>
							<SkipBack className="size-4" />
							首帧
						</Button>
						<Button
							variant="ghost"
							size="sm"
							disabled={busy}
							onClick={() => {
								const video = videoRef.current;
								if (!video) return;
								video.pause();
								setPlaying(false);
								seek((video.currentTime || 0) - 1 / 30);
							}}
						>
							上一帧
						</Button>
						<Button variant="outline" size="sm" disabled={busy} onClick={toggle}>
							{playing ? <Pause className="size-4" /> : <Play className="size-4" />}
							{playing ? "暂停" : "播放"}
						</Button>
						<Button
							variant="ghost"
							size="sm"
							disabled={busy}
							onClick={() => {
								const video = videoRef.current;
								if (!video) return;
								video.pause();
								setPlaying(false);
								seek((video.currentTime || 0) + 1 / 30);
							}}
						>
							下一帧
						</Button>
						<Button
							variant="ghost"
							size="sm"
							disabled={busy}
							onClick={() => seek(Math.max(0, duration - 0.001))}
						>
							<SkipForward className="size-4" />
							尾帧
						</Button>
						<div className="ml-auto flex items-center gap-1.5">
							<Input
								aria-label="截帧秒数"
								className="h-8 w-20"
								placeholder="秒"
								value={manual}
								onChange={(event) => setManual(event.target.value)}
								onKeyDown={(event) => {
									if (event.key !== "Enter") return;
									const value = Number(manual);
									if (manual.trim() !== "" && Number.isFinite(value)) seek(value);
								}}
							/>
							<Button
								variant="outline"
								size="sm"
								disabled={busy}
								onClick={() => {
									const value = Number(manual);
									if (manual.trim() !== "" && Number.isFinite(value)) seek(value);
								}}
							>
								跳转
							</Button>
						</div>
					</div>
					<div className="flex items-center justify-between gap-3 border-t border-border pt-3">
						{error ? (
							<p role="alert" className="text-xs text-error-foreground">
								{error}
							</p>
						) : (
							<span className="text-xs text-muted-foreground">截取当前画面并保存为 PNG。</span>
						)}
						<Button disabled={busy || !src} onClick={() => void capture(`第${time.toFixed(2)}秒`)}>
							<Camera className="size-4" />
							{busy ? "保存中…" : "保存当前帧到素材库"}
						</Button>
					</div>
				</Dialog.Content>
			</Dialog.Portal>
		</Dialog.Root>
	);
}
