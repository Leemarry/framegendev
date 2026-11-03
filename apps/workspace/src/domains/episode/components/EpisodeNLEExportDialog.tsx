import * as Dialog from "@radix-ui/react-dialog";
import { Download, X } from "lucide-react";
import { useState } from "react";
import type {
	ExportWorkspaceEpisodeJianyingDraftRequest,
	ExportWorkspaceEpisodeJianyingDraftResponse,
} from "@/domains/workspace/api/workspace";
import type { EpisodeNLEExportPreflight } from "../lib/jianying-preflight";

export function EpisodeNLEExportDialog({
	initialRoot,
	title,
	onExport,
	onClose,
	preflight,
}: {
	initialRoot: string;
	title: string;
	onExport: (
		request: ExportWorkspaceEpisodeJianyingDraftRequest,
	) => Promise<ExportWorkspaceEpisodeJianyingDraftResponse>;
	onClose: () => void;
	preflight?: EpisodeNLEExportPreflight;
}) {
	const [root, setRoot] = useState(initialRoot);
	const [name, setName] = useState(`${title}-${Date.now()}`);
	const [busy, setBusy] = useState(false);
	const [replaceExisting, setReplaceExisting] = useState(false);
	const [error, setError] = useState("");
	const [result, setResult] = useState<ExportWorkspaceEpisodeJianyingDraftResponse | null>(null);
	const missingCount = preflight ? Math.max(0, preflight.clipCount - preflight.readyCount) : 0;
	const missingBlocks = missingCount > 0 && (preflight?.requireAllClips ?? true);
	const preflightError = !root.trim()
		? "请先在设置中选择剪映草稿文件夹"
		: !preflight
			? ""
			: preflight.clipCount === 0
				? "没有可导出的视频分镜"
				: preflight.readyCount === 0
					? "视频分镜尚未生成，无法导出剪映草稿"
					: missingBlocks
						? `还有 ${missingCount} 个分镜未生成，请先补齐再导出剪映草稿`
						: preflight.unsupportedCount > 0
							? `有 ${preflight.unsupportedCount} 个素材不是本地素材，无法写入剪映草稿`
							: "";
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
						<Dialog.Title>导出剪映草稿</Dialog.Title>
						<Dialog.Close className="nle-icon" disabled={busy} aria-label="关闭导出" title="关闭">
							<X size={16} />
						</Dialog.Close>
					</div>
					<form
						className="nle-form"
						onSubmit={async (event) => {
							event.preventDefault();
							setBusy(true);
							setError("");
							setResult(null);
							try {
								setResult(
									await onExport({
										draftsRoot: root.trim(),
										draftName: name.trim(),
										copyMedia: true,
										replaceExisting,
									}),
								);
							} catch (err) {
								const message =
									typeof err === "object" && err && "message" in err
										? String(err.message)
										: "导出失败，请重试";
								setError(
									/already exists|已存在/i.test(message)
										? "同名草稿已存在，请修改草稿名称或勾选“覆盖同名草稿”"
										: /unsupported media/i.test(message)
											? "存在非本地素材，无法写入剪映草稿"
											: message,
								);
							} finally {
								setBusy(false);
							}
						}}
					>
						<label className="nle-field">
							<span>草稿目录</span>
							<input
								required
								value={root}
								disabled={busy}
								onChange={(e) => setRoot(e.target.value)}
							/>
						</label>
						<label className="nle-field">
							<span>草稿名称</span>
							<input
								required
								value={name}
								disabled={busy}
								onChange={(e) => setName(e.target.value)}
							/>
						</label>
						<label className="flex items-center gap-2 text-xs">
							<input
								type="checkbox"
								className="size-4 shrink-0 cursor-pointer rounded-sm border-border accent-primary"
								checked={replaceExisting}
								disabled={busy}
								onChange={(event) => setReplaceExisting(event.target.checked)}
							/>
							<span>覆盖同名草稿</span>
						</label>
						{preflightError && (
							<p role="alert" className="text-xs text-warning-foreground">
								{preflightError}
							</p>
						)}
						{error && (
							<p role="alert" className="text-xs text-error-foreground">
								{error}
							</p>
						)}
						{result && (
							<div role="status" className="break-all text-xs">
								<p>
									已导出 {result.shotCount} 个分镜 · {(result.durationMicros / 1000000).toFixed(3)}{" "}
									s
								</p>
								<p className="mt-2">{result.draftPath}</p>
							</div>
						)}
						<div className="flex justify-end gap-2">
							<Dialog.Close className="nle-command" disabled={busy}>
								关闭
							</Dialog.Close>
							<button
								className="nle-command"
								type="submit"
								disabled={busy || Boolean(preflightError)}
							>
								<Download size={15} />
								{busy ? "导出中" : "导出"}
							</button>
						</div>
					</form>
				</Dialog.Content>
			</Dialog.Portal>
		</Dialog.Root>
	);
}
