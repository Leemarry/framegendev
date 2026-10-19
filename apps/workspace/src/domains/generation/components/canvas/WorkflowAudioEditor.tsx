import { useEffect, useRef, useState } from "react";
import { GenerationModalShell } from "@/domains/documents/components/GenerationModalShell";
import { uploadMediaAsset, type MediaAsset } from "@/domains/workspace/api/media";
import { Button } from "@/shared/components/ui/button";
import {
	audioClipsWav,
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
	const [preview, setPreview] = useState("");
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
	const invalidate = () => {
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
		setBusy(true);
		setError("");
		try {
			const asset = await uploadMediaAsset(
				new File([wav()], `${label.replace(/[\\/:*?"<>|]/g, "_")}-剪辑.wav`, { type: "audio/wav" }),
				projectId,
			);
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
					选择片段并移动游标分割，删除不需要的部分；粘合后保留原有剪辑缺口。结果导出为 WAV
					并创建新节点。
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
					<div
						role="group"
						aria-label="音频剪辑轨道"
						className="flex min-h-24 gap-1 rounded border border-border bg-muted p-2"
					>
						{clips.map((clip, index) => (
							<button
								key={index}
								aria-pressed={selected === index}
								className={`min-w-16 rounded border p-2 text-sm ${selected === index ? "border-primary bg-primary/10" : "border-border bg-card"}`}
								style={{ flexGrow: clipDuration(clip), flexBasis: 0 }}
								onClick={() => {
									setSelected(index);
									setCursor(
										clips.slice(0, index).reduce((sum, item) => sum + clipDuration(item), 0),
									);
								}}
							>
								片段 {index + 1}
								<br />
								{clipDuration(clip).toFixed(2)} 秒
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
							onChange={(event) => setCursor(Number(event.target.value))}
						/>
					</label>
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
						key={preview}
						src={preview}
						controls
						className="w-full"
						aria-label="剪辑结果预览"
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
