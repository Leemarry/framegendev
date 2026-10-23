import { BookOpen, Loader2, RotateCcw, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import {
	getWorkspaceDocumentHistory,
	getWorkspaceDocumentHistoryVersion,
} from "@/domains/workspace/api/workspace";
import {
	documentSectionVersions,
	extractDocumentSectionContent,
	replaceDocumentSectionContent,
} from "@/domains/documents/lib/document-section-history";
import { listDocumentSections } from "@/domains/documents/lib/sections";
import { useDocumentsStore, type MarkdownDocument } from "@/domains/documents/stores";
import { useToast } from "@/hooks/useToast";
import { Button } from "@/shared/components/ui/button";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "@/shared/components/ui/sheet";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/shared/components/ui/select";

interface DocumentSectionHistoryDialogProps {
	document: MarkdownDocument | null;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	projectId?: string | null;
}

/** 按 H2 章节查看历史并只替换当前章节；保存后由现有保存队列写入新的整篇历史。 */
export function DocumentSectionHistoryDialog({
	document,
	onOpenChange,
	open,
	projectId,
}: DocumentSectionHistoryDialogProps) {
	const toast = useToast();
	const sections = useMemo(() => (document ? listDocumentSections(document) : []), [document]);
	const [sectionId, setSectionId] = useState("");
	const [restoring, setRestoring] = useState(false);
	const [error, setError] = useState("");
	useEffect(() => {
		if (!open) return;
		setError("");
		setSectionId((current) =>
			sections.some((section) => section.blockId === current)
				? current
				: (sections[0]?.blockId ?? ""),
		);
	}, [open, sections]);
	const historyKey =
		open && projectId && document ? ["document-section-history", projectId, document.id] : null;
	const {
		data: history,
		error: historyError,
		isLoading: loadingHistory,
	} = useSWR(historyKey, () => getWorkspaceDocumentHistory(document?.id ?? "", projectId, 30), {
		revalidateOnFocus: false,
	});
	const items = history?.items ?? [];
	const versionKey =
		open && projectId && document && items.length
			? [
					"document-section-versions",
					projectId,
					document.id,
					items.map((item) => item.hash).join("|"),
				]
			: null;
	const { data: versionData, isLoading: loadingVersions } = useSWR(
		versionKey,
		async () => {
			const results = await Promise.allSettled(
				items.map((item) =>
					getWorkspaceDocumentHistoryVersion(document?.id ?? "", item.hash, projectId),
				),
			);
			const versions = results.flatMap((result) =>
				result.status === "fulfilled" ? [result.value.version] : [],
			);
			return {
				failed: results.filter((result) => result.status === "rejected").length,
				versions,
			};
		},
		{ revalidateOnFocus: false },
	);
	const selectedSection = sections.find((section) => section.blockId === sectionId);
	const currentContent =
		document && selectedSection
			? (extractDocumentSectionContent(document.content, document.id, selectedSection.blockId) ??
				"")
			: "";
	const versions = documentSectionVersions(
		versionData?.versions ?? [],
		document?.id ?? "",
		sectionId,
		currentContent,
	);
	const restore = (content: string) => {
		if (!document || !selectedSection) return;
		const state = useDocumentsStore.getState();
		const current = state.documents.find((item) => item.id === document.id);
		if (!current || current.isDirty || current.saveConflict) {
			setError("当前文档有未保存修改，请先保存或处理冲突。");
			return;
		}
		const next = replaceDocumentSectionContent(
			current.content,
			current.id,
			selectedSection.blockId,
			content,
		);
		if (next === null) {
			setError("当前章节已不存在，无法恢复。");
			return;
		}
		setRestoring(true);
		setError("");
		state.updateDocumentContent(current.id, next);
		setRestoring(false);
		toast.success("已恢复此区块", { description: "保存后会生成新的整篇历史版本。" });
		onOpenChange(false);
	};
	return (
		<Sheet open={open} onOpenChange={onOpenChange}>
			<SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-3xl">
				<SheetHeader className="shrink-0 border-b border-border px-4 py-3">
					<div className="flex min-w-0 items-start gap-2">
						<BookOpen className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
						<div className="min-w-0 flex-1">
							<SheetTitle>章节历史</SheetTitle>
							<SheetDescription className="break-words">
								{document?.title ?? "未选择文档"} · 只替换所选区块，其他区块保持不变
							</SheetDescription>
						</div>
						<Button
							size="icon"
							variant="ghost"
							aria-label="关闭章节历史"
							onClick={() => onOpenChange(false)}
						>
							<X />
						</Button>
					</div>
				</SheetHeader>
				<div className="min-h-0 flex-1 overflow-y-auto p-4">
					{sections.length === 0 ? (
						<p className="text-sm text-muted-foreground">文档还没有章节。</p>
					) : (
						<>
							<div className="mb-4 flex flex-wrap items-center gap-2">
								<span className="text-xs text-muted-foreground">选择章节</span>
								<Select value={sectionId} onValueChange={setSectionId}>
									<SelectTrigger aria-label="选择章节" className="h-8 w-64">
										<SelectValue placeholder="选择章节" />
									</SelectTrigger>
									<SelectContent>
										{sections.map((section) => (
											<SelectItem key={section.blockId} value={section.blockId}>
												{section.title}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
							<details className="mb-4 rounded-sm border border-border bg-muted/40 p-3">
								<summary className="cursor-pointer text-xs font-medium">当前区块内容</summary>
								<pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words text-xs text-muted-foreground">
									{currentContent || "当前区块为空"}
								</pre>
							</details>
							{loadingHistory || loadingVersions ? (
								<p className="flex items-center gap-2 text-sm text-muted-foreground">
									<Loader2 className="size-4 animate-spin" />
									加载章节历史
								</p>
							) : historyError ? (
								<p role="alert" className="text-sm text-destructive">
									章节历史加载失败，请稍后重试。
								</p>
							) : versions.length === 0 ? (
								<p className="text-sm text-muted-foreground">这个区块还没有历史版本。</p>
							) : (
								<div className="space-y-3">
									{versionData?.failed ? (
										<p className="text-xs text-warning-foreground">
											部分历史版本加载失败，已展示其余版本。
										</p>
									) : null}
									{versions.map((version) => (
										<article
											key={version.hash}
											className="rounded-sm border border-border bg-card p-3"
										>
											<div className="mb-2 flex flex-wrap items-center justify-between gap-2">
												<span className="text-xs text-muted-foreground">
													{formatTime(version.createdAt)} · {version.hash.slice(0, 7)}
												</span>
												<Button
													size="sm"
													variant="outline"
													disabled={restoring || Boolean(document?.isDirty)}
													onClick={() => restore(version.content)}
												>
													<RotateCcw className="size-3.5" />
													恢复此区块
												</Button>
											</div>
											<pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-muted/40 p-2 text-xs">
												{version.content}
											</pre>
										</article>
									))}
								</div>
							)}
							{error ? (
								<p role="alert" className="mt-3 text-xs text-destructive">
									{error}
								</p>
							) : null}
						</>
					)}
				</div>
			</SheetContent>
		</Sheet>
	);
}

const formatTime = (value: string) => {
	const date = new Date(value);
	return Number.isNaN(date.getTime())
		? value
		: new Intl.DateTimeFormat("zh-CN", {
				month: "2-digit",
				day: "2-digit",
				hour: "2-digit",
				minute: "2-digit",
			}).format(date);
};
