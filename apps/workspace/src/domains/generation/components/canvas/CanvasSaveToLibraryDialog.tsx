import { Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { GenerationDialogShell } from "@/domains/generation/components/GenerationDialogShell";
import { DialogDismissButton } from "@/shared/components/ui/dialog-dismiss";
import { Input } from "@/shared/components/ui/input";
import { uploadMediaAsset, type MediaAsset } from "@/domains/workspace/api/media";
import { apiResourceURL } from "@/shared/lib/api-base";

export interface CanvasOutputChoice {
	id: string;
	label: string;
	/** Value stored on the node output: a resource URL or plain text. */
	value: string;
	dataType: string;
	nodeLabel: string;
}

export interface CanvasSaveToLibraryOptions {
	/** Default file name without extension, e.g. the node label. */
	defaultName: string;
	outputs: CanvasOutputChoice[];
	projectId?: string | null;
}

const extensionFor = (dataType: string, value: string) => {
	const type = dataType.toUpperCase();
	if (type === "TEXT" || type === "STRING") return "md";
	if (type === "IMAGE")
		return value.match(/\.(png|jpe?g|webp|gif|avif)$/i)?.[1]?.toLowerCase() ?? "png";
	if (type === "VIDEO") return value.match(/\.(mp4|webm|mov|mkv)$/i)?.[1]?.toLowerCase() ?? "mp4";
	if (type === "AUDIO")
		return value.match(/\.(mp3|wav|ogg|m4a|flac)$/i)?.[1]?.toLowerCase() ?? "mp3";
	return "bin";
};

const mediaTypeFor = (dataType: string, value: string) => {
	const type = dataType.toUpperCase();
	if (type === "IMAGE") return "image/png";
	if (type === "VIDEO") return "video/mp4";
	if (type === "AUDIO") return "audio/mpeg";
	return value.startsWith("http") ? "application/octet-stream" : "text/markdown";
};

/**
 * "保存到素材库" from Toonflow's canvas asset library: pick which node output to
 * keep, name it, and upload the real bytes into the project asset library.
 */
export function CanvasSaveToLibraryDialog({
	options,
	onOpenChange,
	onSaved,
}: {
	options: CanvasSaveToLibraryOptions | null;
	onOpenChange: (open: boolean) => void;
	onSaved?: (asset: MediaAsset) => void;
}) {
	const [index, setIndex] = useState(0);
	const [name, setName] = useState("");
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState("");
	const output = options?.outputs[index];
	const extension = useMemo(
		() => (output ? extensionFor(output.dataType, output.value) : "bin"),
		[output],
	);

	useEffect(() => {
		setIndex(0);
		setName(options?.defaultName ?? "");
		setError("");
	}, [options]);

	if (!options) return null;

	const nameIsValid = !!name.trim() && !/[\\/]/.test(name);

	const save = async () => {
		if (!output || !nameIsValid) return;
		setSaving(true);
		setError("");
		try {
			const isText =
				output.dataType.toUpperCase() === "TEXT" || output.dataType.toUpperCase() === "STRING";
			const blob = isText
				? new Blob([output.value], { type: "text/markdown" })
				: await fetch(apiResourceURL(output.value)).then(async (response) => {
						if (!response.ok) throw new Error(`读取输出失败：${response.status}`);
						return response.blob();
					});
			const file = new File([blob], `${name.trim()}.${extension}`, {
				type: blob.type || mediaTypeFor(output.dataType, output.value),
			});
			const asset = await uploadMediaAsset(file, options.projectId);
			onSaved?.(asset);
			onOpenChange(false);
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : "保存失败，请重试");
		} finally {
			setSaving(false);
		}
	};

	return (
		<GenerationDialogShell
			open
			title="保存到素材库"
			titleId="workflow-save-to-library-title"
			description="把节点输出保存为项目素材。"
			closeDisabled={saving}
			onOpenChange={onOpenChange}
			footer={
				<div className="flex items-center justify-end gap-2">
					<DialogDismissButton
						type="button"
						variant="ghost"
						size="sm"
						disabled={saving}
						onClick={() => onOpenChange(false)}
					>
						取消
					</DialogDismissButton>
					<DialogDismissButton
						type="button"
						size="sm"
						disabled={saving || !nameIsValid || !output}
						onClick={() => void save()}
					>
						{saving ? <Loader2 className="size-4 animate-spin" /> : null}
						保存
					</DialogDismissButton>
				</div>
			}
		>
			<div className="space-y-3">
				<div className="space-y-1 text-xs">
					<Input
						autoFocus
						aria-label="素材名称"
						placeholder="输入完整文件名"
						value={name}
						disabled={saving}
						onChange={(event) => setName(event.target.value)}
					/>
					{name && !nameIsValid && (
						<p role="alert" className="text-destructive">
							文件名不能包含斜杠
						</p>
					)}
				</div>
				{options.outputs.length > 1 && (
					<label className="block space-y-1 text-xs">
						<span className="text-muted-foreground">节点输出</span>
						<select
							aria-label="节点输出"
							className="w-full rounded-md border border-input bg-background p-2"
							value={index}
							disabled={saving}
							onChange={(event) => setIndex(Number(event.target.value))}
						>
							{options.outputs.map((item, position) => (
								<option key={item.id} value={position}>
									{item.label}
								</option>
							))}
						</select>
					</label>
				)}
				<p className="text-xs text-muted-foreground">
					将保存为 {name.trim() || "未命名"}.{extension}
				</p>
				{error && (
					<p role="alert" className="text-xs text-destructive">
						{error}
					</p>
				)}
			</div>
		</GenerationDialogShell>
	);
}
