import { useEffect, useMemo, useRef, useState } from "react";
import { GenerationModalShell } from "@/domains/documents/components/GenerationModalShell";
import { uploadMediaAsset, type MediaAsset } from "@/domains/workspace/api/media";
import { Button } from "@/shared/components/ui/button";
import http from "@/shared/lib/http";
import {
	audioClipsWav,
	audioWaveformPeaks,
	clipDuration,
	splitAudioClip,
	type AudioClip,
} from "../../lib/workflow-audio-editing";

export function WorkflowAudioEditor({
	src,
	label,
	projectId,
	onClose,
	onAsset,
}: {
	src: string;
	label: string;
	projectId: string;
	onClose: () => void;
	onAsset: (asset: MediaAsset) => void;
}) {
	const [audio, setAudio] = useState<AudioBuffer | null>(null);
	const [clips, setClips] = useState<AudioClip[]>([]);
	const [selected, setSelected] = useState(0);
	const [cursor, setCursor] = useState(0);
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const [format, setFormat] = useState<"wav" | "aac">("aac");
	const [exportSpeed, setExportSpeed] = useState(1);
	const [preview, setPreview] = useState("");
	const player = useRef<HTMLAudioElement>(null);
	const peaks = useMemo(
		() =>
			audio
				? audioWaveformPeaks(
						Array.from({ length: audio.numberOfChannels }, (_, index) =>
							audio.getChannelData(index),
						),
					)
				: [],
		[audio],
	);
	const undo = useRef<AudioClip[][]>([]),
		redo = useRef<AudioClip[][]>([]);
	const mounted = useRef(true);
	useEffect(() => {
		mounted.current = true;
		const controller = new AbortController();
		let context: AudioContext | undefined;
		void (async () => {
			try {
				const response = await fetch(src, { signal: controller.signal });
				if (!response.ok) throw new Error("音频读取失败");
				const bytes = await response.arrayBuffer();
				if (bytes.byteLength > 128 * 1024 * 1024)
					throw new Error("音频文件超过本地剪辑上限 128 MB");
				context = new AudioContext();
				const buffer = await context.decodeAudioData(bytes);
				if (!controller.signal.aborted) {
					setAudio(buffer);
					setClips([[{ start: 0, end: buffer.duration }]]);
				}
			} catch (failure) {
				if (!controller.signal.aborted)
					setError(failure instanceof Error ? failure.message : String(failure));
			} finally {
				if (context && context.state !== "closed") await context.close();
			}
		})();
		return () => {
			mounted.current = false;
			controller.abort();
		};
	}, [src]);
	useEffect(
		() => () => {
			if (preview) URL.revokeObjectURL(preview);
		},
		[preview],
	);
	const duration = clips.reduce((sum, clip) => sum + clipDuration(clip), 0);
	const offset = clips.slice(0, selected).reduce((sum, clip) => sum + clipDuration(clip), 0);
	const seek = (time: number) => {
		const next = Math.max(0, Math.min(duration, time));
		setCursor(next);
		if (player.current?.readyState) player.current.currentTime = next;
	};
	const invalidate = () => {
		player.current?.pause();
		setPreview("");
		setError("");
		setCursor(0);
	};
	const edit = (next: AudioClip[]) => {
		undo.current = [...undo.current.slice(-99), clips];
		redo.current = [];
		setClips(next);
		setSelected(Math.max(0, Math.min(selected, next.length - 1)));
		invalidate();
	};
	const history = (back: boolean) => {
		const from = back ? undo : redo,
			to = back ? redo : undo;
		const next = from.current.pop();
		if (!next) return;
		to.current.push(clips);
		setClips(next);
		setSelected(0);
		invalidate();
	};
	const wav = () => {
		if (!audio) throw new Error("音频尚未加载");
		return new Blob([audioClipsWav(audio, clips)], { type: "audio/wav" });
	};
	const perform = (action: () => void) => {
		try {
			action();
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : String(failure));
		}
	};
	const save = async () => {
		player.current?.pause();
		setBusy(true);
		setError("");
		try {
			let asset = await uploadMediaAsset(
				new File([wav()], `${label.replace(/[\\/:*?"<>|]/g, "_")}-剪辑.wav`, { type: "audio/wav" }),
				projectId,
			);
			if (format === "aac" || exportSpeed !== 1) {
				const response = await http.post<MediaAsset>(
					`/projects/${encodeURIComponent(projectId)}/media-assets/${encodeURIComponent(asset.id)}/process`,
					{ action: "speed", speed: exportSpeed },
					{ timeout: 610000 },
				);
				asset = response.data;
			}
			if (mounted.current) {
				onAsset(asset);
				onClose();
			}
		} catch (failure) {
			if (mounted.current) setError(failure instanceof Error ? failure.message : String(failure));
		} finally {
			if (mounted.current) setBusy(false);
		}
	};
	return (
		<GenerationModalShell
			open
			title={`剪辑音频 · ${label}`}
			titleId="workflow-audio-editor"
			onOpenChange={(open) => {
				if (!open && !busy) onClose();
			}}
		>
			<div
				className="nodrag nopan nowheel space-y-4 overflow-auto p-6"
				onKeyDown={(event) => event.stopPropagation()}
			>
				<p className="text-sm text-muted-foreground">
					选择片段并移动游标分割，删除不需要的部分；粘合后保留原有剪辑缺口。导出后保存到素材库并创建新节点。
				</p>
				{!audio && !error && <p role="status">正在解码音频…</p>}
				<fieldset disabled={busy || !audio} className="space-y-4">
					<div className="flex flex-wrap gap-2">
						<Button variant="outline" disabled={!undo.current.length} onClick={() => history(true)}>
							撤销
						</Button>
						<Button
							variant="outline"
							disabled={!redo.current.length}
							onClick={() => history(false)}
						>
							重做
						</Button>
						<Button
							disabled={
								!clips[selected] ||
								cursor <= offset ||
								cursor >= offset + clipDuration(clips[selected])
							}
							onClick={() =>
								perform(() =>
									edit([
										...clips.slice(0, selected),
										...splitAudioClip(clips[selected], cursor - offset),
										...clips.slice(selected + 1),
									]),
								)
							}
						>
							在游标处分割
						</Button>
						<Button
							variant="outline"
							disabled={clips.length < 2}
							onClick={() => {
								const first = selected > 0 ? selected - 1 : 0;
								edit([
									...clips.slice(0, first),
									[...clips[first], ...clips[first + 1]],
									...clips.slice(first + 2),
								]);
								setSelected(first);
							}}
						>
							粘合相邻片段
						</Button>
						<Button
							variant="outline"
							disabled={!clips.length}
							onClick={() => edit(clips.filter((_, index) => index !== selected))}
						>
							删除选中片段
						</Button>
					</div>
					<div className="flex justify-between text-xs text-muted-foreground" aria-hidden="true">
						{Array.from({ length: 6 }, (_, index) => (
							<span key={index}>{((duration * index) / 5).toFixed(2)}s</span>
						))}
					</div>
					<div
						role="group"
						aria-label="音频剪辑轨道"
						className="relative flex min-h-28 rounded border border-border bg-muted"
					>
						{duration > 0 && (
							<span
								aria-hidden="true"
								className="pointer-events-none absolute inset-y-0 z-10 w-px bg-primary"
								style={{ left: `${(cursor / duration) * 100}%` }}
							/>
						)}
						{clips.map((clip, index) => (
							<button
								key={index}
								aria-pressed={selected === index}
								aria-label={`片段 ${index + 1}，时长 ${clipDuration(clip).toFixed(2)} 秒`}
								className={`relative min-w-0 overflow-hidden rounded border text-xs ${selected === index ? "border-primary bg-primary/10" : "border-border bg-card"}`}
								style={{ flexGrow: clipDuration(clip), flexBasis: 0 }}
								onClick={(event) => {
									setSelected(index);
									const rect = event.currentTarget.getBoundingClientRect();
									const fraction = event.detail
										? Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
										: 0;
									seek(
										clips.slice(0, index).reduce((sum, item) => sum + clipDuration(item), 0) +
											fraction * clipDuration(clip),
									);
								}}
								onKeyDown={(event) => {
									if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
										event.preventDefault();
										seek(cursor + (event.key === "ArrowLeft" ? -0.1 : 0.1));
									}
									if (event.key === "Delete") {
										event.preventDefault();
										edit(clips.filter((_, item) => item !== index));
									}
								}}
							>
								<span className="relative z-10">片段 {index + 1}</span>
								<div className="pointer-events-none flex h-16 text-primary" aria-hidden="true">
									{audio &&
										clip.map((range, part) => (
											<svg
												key={part}
												className="h-full min-w-0"
												style={{
													width: `${((range.end - range.start) / clipDuration(clip)) * 100}%`,
												}}
												viewBox={`${(range.start / audio.duration) * peaks.length} 0 ${((range.end - range.start) / audio.duration) * peaks.length} 100`}
												preserveAspectRatio="none"
											>
												{peaks.map((peak, bar) => (
													<rect
														key={bar}
														x={bar}
														y={50 - Math.max(2, peak * 90) / 2}
														width={0.7}
														height={Math.max(2, peak * 90)}
														fill="currentColor"
													/>
												))}
											</svg>
										))}
								</div>
								<span>{clipDuration(clip).toFixed(2)} 秒</span>
							</button>
						))}
					</div>
					<label className="block text-sm">
						剪辑游标 {cursor.toFixed(2)} / {duration.toFixed(2)} 秒
						<input
							aria-label="剪辑游标"
							type="range"
							className="mt-2 w-full"
							min={0}
							max={duration || 1}
							step={0.01}
							value={cursor}
							onChange={(event) => seek(Number(event.target.value))}
						/>
					</label>
					<div className="flex gap-2">
						<label className="text-sm">
							导出格式
							<select
								aria-label="音频导出格式"
								className="ml-2 rounded border border-input bg-background p-2"
								value={format}
								onChange={(event) => {
									setFormat(event.target.value as "wav" | "aac");
									if (event.target.value === "wav") setExportSpeed(1);
								}}
							>
								<option value="aac">AAC（M4A）</option>
								<option value="wav">WAV</option>
							</select>
						</label>
						{format === "aac" && (
							<label className="text-sm">
								保持音高变速
								<input
									aria-label="剪辑导出速度"
									className="ml-2 w-20 rounded border border-input bg-background p-2"
									type="number"
									min={0.1}
									max={4}
									step={0.1}
									value={exportSpeed}
									onChange={(event) => {
										if (event.target.value && event.target.validity.valid) {
											setExportSpeed(event.target.valueAsNumber);
											if (player.current) player.current.playbackRate = event.target.valueAsNumber;
										}
									}}
								/>
							</label>
						)}
					</div>
					<div className="flex gap-2">
						<Button
							variant="outline"
							disabled={!clips.length}
							onClick={() => perform(() => setPreview(URL.createObjectURL(wav())))}
						>
							试听剪辑结果
						</Button>
						<Button disabled={!clips.length} onClick={() => void save()}>
							{busy ? "正在保存…" : "保存并创建音频节点"}
						</Button>
					</div>
				</fieldset>
				{preview && (
					<audio
						ref={player}
						key={preview}
						src={preview}
						controls
						className="w-full"
						aria-label="剪辑结果预览"
						onLoadedMetadata={(event) => {
							event.currentTarget.playbackRate = exportSpeed;
							event.currentTarget.preservesPitch = true;
							event.currentTarget.currentTime = cursor;
						}}
						onTimeUpdate={(event) => setCursor(event.currentTarget.currentTime)}
						onError={() => setError("剪辑结果无法播放，请重新生成试听文件")}
					/>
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
