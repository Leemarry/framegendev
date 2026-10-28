import * as Dialog from "@radix-ui/react-dialog";
import type { ReactNode } from "react";
import { DialogDismissButton } from "@/shared/components/ui/dialog-dismiss";
import {
	customModelKindLabels,
	type CustomModel,
	type CustomTestResult,
} from "../../api/custom-providers";
import { modelParameterOptions } from "../../lib/custom-provider-inference";

export function CustomField({ title, children }: { title: string; children: ReactNode }) {
	return (
		<label className="grid min-w-0 gap-1 text-sm">
			<span className="text-muted-foreground">{title}</span>
			{children}
		</label>
	);
}
export function CustomDialogShell({
	title,
	onClose,
	children,
	busy = false,
}: {
	title: string;
	onClose: () => void;
	children: ReactNode;
	busy?: boolean;
}) {
	return (
		<Dialog.Root
			open
			onOpenChange={(open) => {
				if (!open && !busy) onClose();
			}}
		>
			<Dialog.Portal>
				<Dialog.Overlay className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm" />
				<Dialog.Content
					aria-describedby={undefined}
					className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border border-border bg-background p-5 shadow-xl"
				>
					<Dialog.Title className="mb-4 pr-8 text-lg font-semibold">{title}</Dialog.Title>
					{!busy && (
						<DialogDismissButton
							aria-label="关闭"
							className="absolute right-3 top-3"
							variant="ghost"
							size="sm"
							onClick={onClose}
						>
							×
						</DialogDismissButton>
					)}
					{children}
				</Dialog.Content>
			</Dialog.Portal>
		</Dialog.Root>
	);
}
const modalityLabel = (value: string) =>
	customModelKindLabels[value as CustomModel["kind"]] ?? value;
export function ModelCapabilitySummary({ model }: { model: CustomModel }) {
	const capabilities = model.capabilities;
	const parameters = modelParameterOptions(model);
	const referenceLimit = capabilities?.params?.maxReferenceImages ?? model.maxReferenceImages;
	return (
		<div className="space-y-1 break-words text-xs text-muted-foreground">
			<p>
				{customModelKindLabels[model.kind] ?? "未确认"} · 输入：
				{capabilities?.input?.map(modalityLabel).join(" / ") || "未声明"} · 输出：
				{capabilities?.output?.map(modalityLabel).join(" / ") || "未声明"}
			</p>
			{capabilities?.operations?.length ? <p>操作：{capabilities.operations.join(" / ")}</p> : null}
			{parameters.map(({ label, values }) => (
				<p key={label}>
					{label}：{values.join(" / ")}
				</p>
			))}
			{referenceLimit !== undefined ? <p>最多参考图片：{referenceLimit}</p> : null}
			{capabilities?.unknown ? <p className="text-warning-foreground">能力未确认</p> : null}
			{!capabilities ? <p>旧版声明；未声明的能力与参数保持未知。</p> : null}
		</div>
	);
}
export function downloadProviderJSON(value: unknown, filename: string) {
	const url = URL.createObjectURL(
		new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
	);
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = filename;
	anchor.click();
	window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ProviderTestSummary({
	result,
	revision,
	showOutput = false,
}: {
	result?: CustomTestResult;
	revision: string;
	showOutput?: boolean;
}) {
	if (!result) return <p className="text-xs text-muted-foreground">未测试</p>;
	const current = result.revision === revision;
	const label = result.pending ? "等待上游结果" : result.passed ? "测试通过" : "测试失败";
	return (
		<div
			role={showOutput ? "status" : undefined}
			className="space-y-1 break-words text-xs text-muted-foreground"
		>
			<p
				className={
					current
						? result.pending
							? "text-warning-foreground"
							: result.passed
								? "text-success-foreground"
								: "text-error-foreground"
						: undefined
				}
			>
				{current ? label : `当前配置未测试；历史${label}`} · {result.modelId} · {result.operation}
			</p>
			<p>{new Date(result.testedAt).toLocaleString()}</p>
			{showOutput ? (
				<>
					<p>{result.message}</p>
					{result.pending && result.taskId ? <p>可继续查询的任务：{result.taskId}</p> : null}
					{result.text ? (
						<pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-muted p-2 font-sans">
							{result.text}
						</pre>
					) : null}
					{result.artifacts?.map((artifact, index) => (
						<p key={index}>
							已验证产物：{artifact.kind} · {artifact.mimeType} · {artifact.bytes} bytes
						</p>
					))}
				</>
			) : null}
		</div>
	);
}
