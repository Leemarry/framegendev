import * as Dialog from "@radix-ui/react-dialog";
import { Download, X } from "lucide-react";
import { useRef, useState } from "react";
import type {
	WorkspaceEpisodeVideoExportResult,
	WorkspaceEpisodeVideoResolution,
} from "@/domains/workspace/api/workspace";

export function EpisodeNLEVideoExportDialog({
	title,
	onExport,
	onClose,
}: {
	title: string;
	onExport: (
		resolution: WorkspaceEpisodeVideoResolution,
		signal: AbortSignal,
	) => Promise<WorkspaceEpisodeVideoExportResult>;
	onClose: () => void;
}) {
	const [resolution, setResolution] = useState<WorkspaceEpisodeVideoResolution>("1080p");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [result, setResult] = useState<WorkspaceEpisodeVideoExportResult | null>(null);
	const controllerRef = useRef<AbortController | null>(null);

	const download = (exported: WorkspaceEpisodeVideoExportResult) => {
		const url = URL.createObjectURL(exported.blob);
		const link = document.createElement("a");
		link.href = url;
		link.download = exported.filename;
		document.body.append(link);
		link.click();
		link.remove();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	};

	const exportVideo = async () => {
		if (busy) return;
		const controller = new AbortController();
		controllerRef.current = controller;
		setBusy(true);
		setError("");
		setResult(null);
		try {
			const exported = await onExport(resolution, controller.signal);
			setResult(exported);
			download(exported);
		} catch (err) {
			if (controller.signal.aborted) return;
			setError(
				typeof err === "object" && err && "message" in err
					? String(err.message)
					: "导出失败，请重试",
			);
		} finally {
			controllerRef.current = null;
			setBusy(false);
		}
	};

	const cancel = () => {
		controllerRef.current?.abort();
		controllerRef.current = null;
		setBusy(false);
	};

	return (
		<Dialog.Root
			open
			onOpenChange={(open) => {
				if (!open && !busy) onClose();
			}}
		>
			<Dialog.Portal>
				<Dialog.Overlay className="nle-confirm-overlay" />
				<Dialog.Content
					className="nle-confirm"
					aria-describedby={undefined}
					onEscapeKeyDown={(event) => {
						if (busy) event.preventDefault();
					}}
					onPointerDownOutside={(event) => event.preventDefault()}
				>
					<div className="mb-4 flex items-center justify-between">
						<Dialog.Title>导出成片</Dialog.Title>
						<Dialog.Close
							className="nle-icon"
							disabled={busy}
							aria-label="关闭导出成片"
							title="关闭"
						>
							<X size={16} />
						</Dialog.Close>
					</div>
					<div className="nle-form">
						<label className="nle-field">
							<span>清晰度</span>
							<select
								aria-label="导出清晰度"
								value={resolution}
								disabled={busy}
								onChange={(event) =>
									setResolution(event.target.value as WorkspaceEpisodeVideoResolution)
								}
							>
								<option value="1080p">1080P（横屏 1920×1080 / 竖屏 1080×1920）</option>
								<option value="720p">720P（更快导出）</option>
							</select>
						</label>
						<p className="text-xs text-muted-foreground">
							将《{title}》当前工作台时间线渲染为
							MP4，未保存的修改也会一起导出；画面、字幕、配乐和变速会合成为成片。
						</p>
						{busy && (
							<div role="status" aria-live="polite" className="space-y-2">
								<div className="h-1.5 overflow-hidden rounded-full bg-muted">
									<div className="h-full w-1/3 animate-pulse rounded-full bg-primary" />
								</div>
								<p className="text-xs text-muted-foreground">正在渲染成片，请勿关闭工作台…</p>
							</div>
						)}
						{error && (
							<p role="alert" className="text-xs text-error-foreground">
								{error}
							</p>
						)}
						{result && (
							<div role="status" className="space-y-1 text-xs">
								<p className="text-success-foreground">
									已生成 {result.filename} · {result.durationSeconds.toFixed(2)} 秒
								</p>
								{result.skippedClips > 0 && (
									<p className="text-warning-foreground">
										末尾有 {result.skippedClips} 个片段尚未生成，已跳过。
									</p>
								)}
								<button className="nle-command" type="button" onClick={() => download(result)}>
									<Download size={15} />
									再次下载
								</button>
							</div>
						)}
						<div className="flex justify-end gap-2">
							{busy ? (
								<button className="nle-command" type="button" onClick={cancel}>
									取消导出
								</button>
							) : (
								<Dialog.Close className="nle-command">关闭</Dialog.Close>
							)}
							<button
								className="nle-command"
								type="button"
								disabled={busy}
								onClick={() => void exportVideo()}
							>
								<Download size={15} />
								{busy ? "渲染中" : "导出成片"}
							</button>
						</div>
					</div>
				</Dialog.Content>
			</Dialog.Portal>
		</Dialog.Root>
	);
}
