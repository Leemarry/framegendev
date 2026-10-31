import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
	CheckCircle2,
	History,
	Loader2,
	MessageSquareText,
	RotateCcw,
	Save,
	Trash2,
	X,
} from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import {
	type PromptTemplate,
	type PromptTemplateCategory,
	type PromptTemplateVersion,
	applyPromptTemplateVersion,
	deletePromptTemplateVersion,
	listPromptTemplateVersions,
	listPromptTemplates,
	promptTemplatesKey,
	promptTemplateVersionsKey,
	resetPromptTemplate,
	savePromptTemplateVersion,
} from "@/domains/settings/api/prompt-templates";
import { filterPromptTemplatesByCategory } from "@/domains/settings/lib/system-prompt-templates";
import { useToast } from "@/hooks/useToast";
import { confirmDialog } from "@/shared/components/callable/ConfirmDialog";
import { Alert, AlertDescription } from "@/shared/components/ui/alert";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { DialogClose, DialogDismissButton } from "@/shared/components/ui/dialog-dismiss";
import { dialogContentMotion } from "@/shared/components/ui/dialog-motion";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { errorMessage } from "@/shared/lib/error-message";
import { cn, formatDate } from "@/shared/lib/utils";
import { SettingsMarkdownEditor, SettingsMarkdownPreview } from "./SettingsMarkdownEditor";
import { SystemPromptUsageCard } from "./SystemPromptUsageCard";

/**
 * 系统提示词编辑器：左侧选择提示词，右侧查看当前生效内容与版本历史。
 *
 * 版本只在用户点「保存」时产生；一条提示词同一时刻只应用一个版本，
 * 保存即应用，回滚即应用旧版本，删除版本只删历史不动当前内容。
 *
 * 系统助手提示词（`assistant`）与智能体指令（`agent`）共用这一份编辑器，
 * 差别只在筛选的分类和几处文案。
 */
export const SystemPromptTemplatesPanel: React.FC<{
	category?: PromptTemplateCategory;
}> = ({ category = "assistant" }) => {
	const copy = promptTemplateCopy[category];
	const toast = useToast();
	const {
		data,
		isLoading,
		mutate: mutateTemplates,
	} = useSWR(promptTemplatesKey, listPromptTemplates);
	const versionLimit = data?.versionLimit ?? 5;
	const templateList = useMemo(
		() => filterPromptTemplatesByCategory(data?.templates, category),
		[data?.templates, category],
	);
	const [selectedId, setSelectedId] = useState("");
	const [draftContent, setDraftContent] = useState("");
	const [draftLabel, setDraftLabel] = useState("");
	const [editDialogOpen, setEditDialogOpen] = useState(false);
	const [isSaving, setIsSaving] = useState(false);
	const [isResetting, setIsResetting] = useState(false);
	const [busyVersionId, setBusyVersionId] = useState("");

	const selectedTemplate = useMemo(
		() => templateList.find((template) => template.id === selectedId) ?? templateList[0],
		[selectedId, templateList],
	);
	const {
		data: versions = [],
		isLoading: versionsLoading,
		mutate: mutateVersions,
	} = useSWR(selectedTemplate ? promptTemplateVersionsKey(selectedTemplate.id) : null, () =>
		listPromptTemplateVersions(selectedTemplate?.id ?? ""),
	);

	useEffect(() => {
		if (!templateList.length) return;
		if (!selectedId || !templateList.some((template) => template.id === selectedId)) {
			setSelectedId(templateList[0].id);
		}
	}, [selectedId, templateList]);

	const applyTemplateResult = async (template: PromptTemplate) => {
		await mutateTemplates(
			(current) =>
				current
					? {
							...current,
							templates: current.templates.map((item) =>
								item.id === template.id ? template : item,
							),
						}
					: current,
			false,
		);
		await mutateVersions();
	};

	const openEditDialog = () => {
		if (!selectedTemplate) return;
		setDraftContent(selectedTemplate.content);
		setDraftLabel("");
		setEditDialogOpen(true);
	};

	const closeEditDialog = () => {
		setEditDialogOpen(false);
		setDraftContent("");
		setDraftLabel("");
	};

	const saveVersion = async () => {
		if (!selectedTemplate) return;
		setIsSaving(true);
		try {
			const result = await savePromptTemplateVersion(selectedTemplate.id, {
				content: draftContent,
				label: draftLabel,
			});
			await applyTemplateResult(result.template);
			closeEditDialog();
			toast.success("已保存为新版本并应用");
		} catch (error) {
			toast.error("保存失败", { description: errorMessage(error) });
		} finally {
			setIsSaving(false);
		}
	};

	const resetToOfficial = async () => {
		if (!selectedTemplate) return;
		setIsResetting(true);
		try {
			const template = await resetPromptTemplate(selectedTemplate.id);
			await applyTemplateResult(template);
			toast.success("已恢复官方默认", { description: "已保存的版本仍然保留，可随时切回。" });
		} catch (error) {
			toast.error("恢复默认失败", { description: errorMessage(error) });
		} finally {
			setIsResetting(false);
		}
	};

	const applyVersion = async (version: PromptTemplateVersion) => {
		if (!selectedTemplate) return;
		setBusyVersionId(version.id);
		try {
			const template = await applyPromptTemplateVersion(selectedTemplate.id, version.id);
			await applyTemplateResult(template);
			toast.success("已应用该版本");
		} catch (error) {
			toast.error("应用版本失败", { description: errorMessage(error) });
		} finally {
			setBusyVersionId("");
		}
	};

	const removeVersion = async (version: PromptTemplateVersion) => {
		if (!selectedTemplate) return;
		const confirmed = await confirmDialog({
			title: "删除这个版本？",
			description: version.applied
				? "删除后当前生效内容不变，但这份版本记录会消失，之后无法再切回它。"
				: "删除后这份版本记录会消失，之后无法再切回它。",
			confirmLabel: "删除",
			variant: "destructive",
		});
		if (!confirmed) return;
		setBusyVersionId(version.id);
		try {
			const template = await deletePromptTemplateVersion(selectedTemplate.id, version.id);
			await applyTemplateResult(template);
			toast.success("版本已删除");
		} catch (error) {
			toast.error("删除版本失败", { description: errorMessage(error) });
		} finally {
			setBusyVersionId("");
		}
	};

	const versionCount = versions.length || selectedTemplate?.versionCount || 0;
	const reachedVersionLimit = versionCount >= versionLimit;

	return (
		<>
			<SystemPromptVersionDialog
				content={draftContent}
				isSaving={isSaving}
				label={draftLabel}
				open={editDialogOpen}
				placeholder={copy.editorPlaceholder}
				onCancel={closeEditDialog}
				onContentChange={setDraftContent}
				onLabelChange={setDraftLabel}
				onOpenChange={(open) => {
					if (open) {
						openEditDialog();
						return;
					}
					closeEditDialog();
				}}
				onSave={() => void saveVersion()}
			/>

			<div className="flex h-full min-h-0 flex-col gap-3 px-5 py-5">
				{isLoading && templateList.length === 0 ? (
					<p className={messageClassName}>{copy.loadingMessage}</p>
				) : !selectedTemplate ? (
					<p className={messageClassName}>{copy.emptyMessage}</p>
				) : (
					<div className="grid min-h-0 flex-1 grid-rows-[minmax(8rem,13rem)_minmax(0,1fr)] gap-3 md:grid-cols-[15rem_minmax(0,1fr)] md:grid-rows-1">
						<div
							role="listbox"
							aria-label={copy.listLabel}
							className="min-h-0 overflow-y-auto rounded-md border border-border"
						>
							{templateList.map((template) => {
								const active = template.id === selectedTemplate.id;
								return (
									<button
										key={template.id}
										type="button"
										role="option"
										aria-selected={active}
										onClick={() => setSelectedId(template.id)}
										className={cn(
											"flex w-full items-center gap-2 border-l-2 px-3 py-2 text-left",
											active
												? "border-primary bg-ide-list-hover"
												: "border-transparent hover:bg-ide-list-hover",
										)}
									>
										<span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
											{template.name}
										</span>
										<VersionSourceBadge template={template} />
									</button>
								);
							})}
						</div>

						<div className="flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto rounded-md border border-border p-3">
							<div className="flex flex-wrap items-start justify-between gap-2">
								<div className="min-w-0">
									<p className="truncate text-sm font-medium text-foreground">
										{selectedTemplate.name}
									</p>
									<p className="mt-0.5 text-xs text-muted-foreground">{copy.hint}</p>
								</div>
								<div className="flex shrink-0 items-center gap-2">
									{selectedTemplate.overridden ? (
										<Button
											type="button"
											variant="outline"
											size="sm"
											onClick={() => void resetToOfficial()}
											disabled={isResetting}
										>
											<RotateCcw className="size-4" />
											<span>{isResetting ? "恢复中" : "恢复默认"}</span>
										</Button>
									) : null}
									<Button type="button" size="sm" onClick={openEditDialog}>
										<Save className="size-4" />
										<span>保存为新版本</span>
									</Button>
								</div>
							</div>

							{selectedTemplate.description ? (
								<p className="text-xs leading-5 text-muted-foreground">
									{selectedTemplate.description}
								</p>
							) : null}

							<SystemPromptUsageCard templateID={selectedTemplate.id} />

							{reachedVersionLimit ? (
								<Alert>
									<AlertDescription>
										这条提示词已保存 {versionCount} 个版本，建议不超过 {versionLimit}{" "}
										个；仍可继续保存，但建议先删除不再需要的版本。
									</AlertDescription>
								</Alert>
							) : null}

							<div className="flex flex-col gap-2">
								<div className="flex items-center justify-between gap-2">
									<Label
										id="system-prompt-template-content-label"
										className="text-sm font-medium text-foreground"
									>
										当前生效内容
									</Label>
									<span className="flex items-center gap-1 text-xs text-muted-foreground">
										<MessageSquareText className="size-3.5" />
										{countLines(selectedTemplate.content)} 行
									</span>
								</div>
								<SettingsMarkdownPreview
									ariaLabelledBy="system-prompt-template-content-label"
									cacheKey={selectedTemplate.id}
									className="min-h-48"
									placeholder="当前使用官方默认内容。"
									value={selectedTemplate.content}
								/>
							</div>

							<div className="flex flex-col gap-2">
								<div className="flex items-center justify-between gap-2">
									<Label className="flex items-center gap-1 text-sm font-medium text-foreground">
										<History className="size-3.5" />
										版本历史
									</Label>
									<span className="text-xs text-muted-foreground">
										{versionCount} / 建议 {versionLimit}
									</span>
								</div>
								<div className="min-h-0 rounded-md border border-border">
									{versionsLoading && versions.length === 0 ? (
										<p className="px-3 py-2 text-xs text-muted-foreground">正在加载版本。</p>
									) : versions.length === 0 ? (
										<p className="px-3 py-2 text-xs text-muted-foreground">
											还没有保存过版本。点「保存为新版本」后，这里会记录每次保存的内容。
										</p>
									) : (
										<ul className="divide-y divide-border">
											{versions.map((version) => (
												<li
													key={version.id}
													className="flex items-start justify-between gap-3 px-3 py-2"
												>
													<div className="min-w-0">
														<div className="flex min-w-0 items-center gap-2">
															<span className="truncate text-xs font-medium text-foreground">
																{version.label || versionContentTitle(version)}
															</span>
															{version.applied ? (
																<Badge variant="secondary" className="rounded-md">
																	<CheckCircle2 className="mr-1 size-3" />
																	使用中
																</Badge>
															) : null}
														</div>
														<p className="mt-0.5 text-[11px] text-muted-foreground">
															{formatDate(version.createdAt)} · {countLines(version.content)} 行
														</p>
													</div>
													<div className="flex shrink-0 items-center gap-1">
														<Button
															type="button"
															variant="outline"
															size="sm"
															onClick={() => void applyVersion(version)}
															disabled={version.applied || busyVersionId === version.id}
														>
															{busyVersionId === version.id ? (
																<Loader2 className="size-3.5 animate-spin" />
															) : null}
															<span>{version.applied ? "已应用" : "应用"}</span>
														</Button>
														<Button
															type="button"
															variant="ghost"
															size="icon"
															aria-label={`删除版本 ${version.label || versionContentTitle(version)}`}
															onClick={() => void removeVersion(version)}
															disabled={busyVersionId === version.id}
														>
															<Trash2 className="size-3.5" />
														</Button>
													</div>
												</li>
											))}
										</ul>
									)}
								</div>
							</div>
						</div>
					</div>
				)}
			</div>
		</>
	);
};

const SystemPromptVersionDialog: React.FC<{
	content: string;
	isSaving: boolean;
	label: string;
	open: boolean;
	placeholder: string;
	onCancel: () => void;
	onContentChange: (content: string) => void;
	onLabelChange: (label: string) => void;
	onOpenChange: (open: boolean) => void;
	onSave: () => void;
}> = ({
	content,
	isSaving,
	label,
	open,
	placeholder,
	onCancel,
	onContentChange,
	onLabelChange,
	onOpenChange,
	onSave,
}) => (
	<DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
		<DialogPrimitive.Portal>
			<DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-foreground/30 backdrop-blur-sm data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 duration-200" />
			<DialogPrimitive.Content
				className={cn(
					"fixed left-1/2 top-1/2 z-50 flex max-h-[min(86vh,46rem)] w-[min(56rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-2xl outline-none",
					dialogContentMotion,
				)}
				aria-describedby="system-prompt-version-description"
			>
				<header className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-4 py-3">
					<div className="min-w-0">
						<DialogPrimitive.Title className="text-sm font-semibold text-foreground">
							保存为新版本
						</DialogPrimitive.Title>
						<DialogPrimitive.Description
							id="system-prompt-version-description"
							className="mt-1 text-xs text-muted-foreground"
						>
							保存一份版本记录并立即应用；之后可以随时切回旧版本或恢复默认。
						</DialogPrimitive.Description>
					</div>
					<DialogClose asChild>
						<Button type="button" variant="ghost" size="icon" aria-label="关闭保存版本">
							<X className="size-4" />
						</Button>
					</DialogClose>
				</header>

				<div className="grid min-h-0 flex-1 gap-3 overflow-y-auto p-4">
					<div className="grid gap-2">
						<Label
							htmlFor="system-prompt-version-label"
							className="text-sm font-medium text-foreground"
						>
							版本备注
						</Label>
						<Input
							id="system-prompt-version-label"
							value={label}
							maxLength={60}
							placeholder="例如：更严格地保留否定约束"
							onChange={(event) => onLabelChange(event.currentTarget.value)}
						/>
						<p className="text-xs text-muted-foreground">可以不填，默认显示内容首行。</p>
					</div>
					<div className="grid gap-2">
						<div className="flex items-center justify-between gap-2">
							<Label
								id="system-prompt-version-content-label"
								className="text-sm font-medium text-foreground"
							>
								提示词内容
							</Label>
							<span className="flex items-center gap-1 text-xs text-muted-foreground">
								<MessageSquareText className="size-3.5" />
								{countLines(content)} 行
							</span>
						</div>
						<SettingsMarkdownEditor
							ariaLabelledBy="system-prompt-version-content-label"
							placeholder={placeholder}
							value={content}
							onChange={onContentChange}
						/>
					</div>
				</div>

				<footer className="flex shrink-0 justify-end gap-2 border-t border-border px-4 py-3">
					<DialogDismissButton type="button" variant="ghost" onClick={onCancel}>
						取消
					</DialogDismissButton>
					<DialogDismissButton
						type="button"
						onClick={onSave}
						disabled={isSaving || !content.trim()}
					>
						<Save className="size-4" />
						<span>{isSaving ? "保存中" : "保存并应用"}</span>
					</DialogDismissButton>
				</footer>
			</DialogPrimitive.Content>
		</DialogPrimitive.Portal>
	</DialogPrimitive.Root>
);

const VersionSourceBadge: React.FC<{ template: PromptTemplate }> = ({ template }) => (
	<Badge variant={template.overridden ? "secondary" : "outline"} className="shrink-0 rounded-md">
		{template.overridden ? "已覆盖" : "官方默认"}
	</Badge>
);

const versionContentTitle = (version: PromptTemplateVersion) => {
	const firstLine = version.content
		.replace(/\r\n/g, "\n")
		.split("\n")
		.map((line) => line.trim())
		.find(Boolean);
	return firstLine ? truncate(firstLine, 32) : "未命名版本";
};

const truncate = (value: string, max: number) =>
	value.length > max ? `${value.slice(0, max)}…` : value;

const countLines = (content: string) => {
	const normalized = content.replace(/\r\n/g, "\n").trim();
	if (!normalized) return 0;
	return normalized.split("\n").length;
};

const messageClassName = "py-2 text-sm text-muted-foreground";

/** 两种可编辑提示词共用同一套界面，只在文案上区分。 */
const promptTemplateCopy: Record<
	PromptTemplateCategory,
	{
		editorPlaceholder: string;
		emptyMessage: string;
		hint: string;
		listLabel: string;
		loadingMessage: string;
	}
> = {
	assistant: {
		editorPlaceholder: "编写系统助手提示词...",
		emptyMessage: "没有可编辑的系统助手提示词。",
		hint: "由程序在调用模型时附加，不进入智能体的固定指令。",
		listLabel: "系统助手提示词",
		loadingMessage: "正在加载系统助手提示词。",
	},
	agent: {
		editorPlaceholder: "编写智能体固定指令...",
		emptyMessage: "没有可编辑的智能体指令。",
		hint: "拼装进智能体的固定系统提示词，改完下一轮对话即生效。",
		listLabel: "智能体指令",
		loadingMessage: "正在加载智能体指令。",
	},
};
