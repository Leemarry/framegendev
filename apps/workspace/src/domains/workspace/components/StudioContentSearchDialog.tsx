import { CornerDownLeft, Loader2, Search, X, type LucideIcon } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import useSWR from "swr";
import {
	defaultGenerationConversationScopeId,
	type GenerationConversation,
	type GenerationTask,
	getGenerationConversations,
	getGenerationLogs,
} from "@/domains/generation/api/generation";
import { studioKindMetas } from "@/domains/generation/lib/studio-kinds";
import type { StudioTab } from "@/domains/workspace/components/ProjectNavigatorTypes";
import {
	DialogDismissButton,
	isolateDialogDismissPointerDown,
} from "@/shared/components/ui/dialog-dismiss";
import {
	dialogContentMotion,
	dialogOverlayMotion,
	useDialogPresence,
} from "@/shared/components/ui/dialog-motion";
import { Input } from "@/shared/components/ui/input";
import { cn } from "@/shared/lib/utils";

interface StudioContentSearchDialogProps {
	onOpenChange: (open: boolean) => void;
	/** 打开某条结果：有归属会话就进会话，没有就落到对应生成类型的最近会话。 */
	onOpenConversation: (kind: StudioTab, conversationId: string) => void;
	open: boolean;
}

type ResultGroup = "conversation" | "task";

interface StudioSearchRecord {
	/** 命中后要去哪：会话 id；空串表示进该 kind 的最近会话。 */
	conversationId: string;
	/** 生成记录所属会话名，会话本身留空。 */
	conversationTitle: string;
	icon: LucideIcon;
	key: string;
	kind: StudioTab;
	kindLabel: string;
	/** 参与匹配的整段文本（标题 + 提示词/正文），已归一化。 */
	searchText: string;
	snippet: string;
	title: string;
	updatedAt: string;
}

interface StudioSearchResult extends StudioSearchRecord {
	group: ResultGroup;
	matchLabel: string;
	score: number;
}

const conversationResultLimit = 20;
const taskResultLimit = 20;
const recentConversationLimit = 8;
const recentTaskLimit = 8;
/** 只取最近这么多条生成记录当搜索底料，够覆盖日常回溯，也不至于把全库拉下来。 */
const taskScanLimit = 300;

const studioSearchConversationsKey = ["studio-search-conversations"] as const;
const studioSearchTasksKey = ["studio-search-tasks"] as const;

/**
 * 创作域的全局搜索。
 *
 * 创作侧栏列的是生成会话（图片/视频/文本/音频），所以这里的搜索也必须落在创作内容上：
 * 会话标题 + 每条生成记录的提示词。**不搜项目文档**——那是项目侧栏的搜索，
 * 两边域不同，混在一起用户会以为搜错了。
 */
export const StudioContentSearchDialog: React.FC<StudioContentSearchDialogProps> = ({
	onOpenChange,
	onOpenConversation,
	open,
}) => {
	const inputRef = useRef<HTMLInputElement>(null);
	const [query, setQuery] = useState("");
	const [activeIndex, setActiveIndex] = useState(0);
	const present = useDialogPresence(open);

	const { data: conversations = [], isLoading: isLoadingConversations } = useSWR(
		open ? studioSearchConversationsKey : null,
		loadStudioConversations,
	);
	const { data: tasks = [], isLoading: isLoadingTasks } = useSWR(
		open ? studioSearchTasksKey : null,
		async () => (await getGenerationLogs(taskScanLimit)).tasks,
	);

	const conversationTitleById = useMemo(
		() => new Map(conversations.map((record) => [record.conversationId, record.title])),
		[conversations],
	);
	const taskRecords = useMemo<StudioSearchRecord[]>(() => {
		const kindMetaByKind = new Map(studioKindMetas.map((meta) => [meta.kind, meta]));
		return tasks.flatMap((task) => {
			const record = taskRecord(task, kindMetaByKind, conversationTitleById);
			return record ? [record] : [];
		});
	}, [conversationTitleById, tasks]);

	const isLoading = isLoadingConversations || isLoadingTasks;
	const hasQuery = query.trim().length > 0;
	const results = useMemo(
		() =>
			mergeResults(
				searchRecords(
					conversations,
					query,
					hasQuery ? conversationResultLimit : recentConversationLimit,
					"conversation",
				),
				searchRecords(taskRecords, query, hasQuery ? taskResultLimit : recentTaskLimit, "task"),
			),
		[conversations, hasQuery, query, taskRecords],
	);
	const activeResult = results[activeIndex];

	useEffect(() => {
		if (!open) return;
		setQuery("");
		setActiveIndex(0);
		requestAnimationFrame(() => inputRef.current?.focus());
	}, [open]);

	useEffect(() => {
		setActiveIndex(0);
	}, [query]);

	useEffect(() => {
		if (!open) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.preventDefault();
				onOpenChange(false);
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [onOpenChange, open]);

	if (!present) return null;

	const dialogState = open ? "open" : "closed";

	const openResult = (result: StudioSearchResult | undefined) => {
		if (!result) return;
		onOpenConversation(result.kind, result.conversationId);
		onOpenChange(false);
	};

	return createPortal(
		<div
			data-state={dialogState}
			className={cn(
				"fixed inset-0 z-[var(--z-index-modal)] flex items-start justify-center bg-background/70 px-4 pt-[var(--search-dialog-offset-top)] backdrop-blur-xs",
				dialogOverlayMotion,
				!open && "pointer-events-none",
			)}
			onMouseDown={(event) => {
				if (event.target === event.currentTarget) onOpenChange(false);
			}}
		>
			<div
				data-state={dialogState}
				role="dialog"
				aria-modal="true"
				aria-label="搜索创作内容"
				className={cn(
					"flex max-h-[var(--search-dialog-max-height)] w-full max-w-[var(--search-dialog-max-width)] flex-col overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-2xl",
					dialogContentMotion,
				)}
			>
				<div className="flex h-12 items-center gap-2 border-b border-border px-4">
					<Search className="size-4 shrink-0 text-muted-foreground" />
					<Input
						ref={inputRef}
						value={query}
						onChange={(event) => setQuery(event.target.value)}
						onKeyDown={(event) => {
							if (event.key === "ArrowDown") {
								event.preventDefault();
								setActiveIndex((index) => Math.min(index + 1, Math.max(results.length - 1, 0)));
							} else if (event.key === "ArrowUp") {
								event.preventDefault();
								setActiveIndex((index) => Math.max(index - 1, 0));
							} else if (event.key === "Enter") {
								event.preventDefault();
								openResult(activeResult);
							}
						}}
						placeholder="搜索创作会话和生成记录"
						className="h-10 border-transparent bg-transparent px-0 text-sm shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
					/>
					<DialogDismissButton
						type="button"
						variant="ghost"
						size="icon"
						className="size-8 text-muted-foreground"
						onClick={() => onOpenChange(false)}
						aria-label="关闭搜索"
					>
						<X className="size-4" />
					</DialogDismissButton>
				</div>

				<div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2 text-xs text-muted-foreground">
					<span>
						{hasQuery
							? `找到 ${results.length} 条创作内容`
							: isLoading
								? "正在加载创作内容"
								: "最近会话与生成记录"}
					</span>
					<div className="flex items-center gap-3">
						{isLoading ? (
							<span className="flex items-center gap-1.5">
								<Loader2 className="size-3.5 animate-spin" />
								加载中
							</span>
						) : null}
						<span className="hidden items-center gap-1 sm:flex">
							<CornerDownLeft className="size-3.5" />
							打开
						</span>
					</div>
				</div>

				<div className="min-h-[var(--search-dialog-results-min-height)] overflow-y-auto p-2">
					{results.length > 0 ? (
						<div className="space-y-1">
							{results.map((result, index) => {
								const Icon = result.icon;
								const isActive = index === activeIndex;
								const showGroupHeader = index === 0 || results[index - 1].group !== result.group;
								return (
									<div key={result.key}>
										{showGroupHeader ? (
											<p className="px-3 pt-1 pb-0.5 text-2xs font-medium text-muted-foreground">
												{result.group === "conversation" ? "生成会话" : "生成记录"}
											</p>
										) : null}
										<button
											type="button"
											onMouseEnter={() => setActiveIndex(index)}
											onPointerDown={(event) => isolateDialogDismissPointerDown(event)}
											onClick={() => openResult(result)}
											className={cn(
												"flex w-full items-start gap-3 rounded-sm px-3 py-2 text-left transition-colors",
												isActive
													? "bg-ide-list-active text-ide-list-active-foreground"
													: "hover:bg-ide-list-hover",
											)}
										>
											<div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-sm bg-ide-toolbar text-muted-foreground">
												<Icon className="size-4" />
											</div>
											<div className="min-w-0 flex-1">
												<div className="flex min-w-0 items-center gap-2">
													<span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
														{result.title}
													</span>
													<span className="shrink-0 text-xs text-muted-foreground">
														{result.conversationTitle || result.kindLabel}
													</span>
												</div>
												<div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
													<span className="shrink-0">
														{result.group === "conversation" ? "会话" : "提示词"}
													</span>
													<span className="shrink-0">·</span>
													<span className="shrink-0">{result.kindLabel}</span>
													{result.matchLabel ? (
														<>
															<span className="shrink-0">·</span>
															<span className="shrink-0">{result.matchLabel}</span>
														</>
													) : null}
													<span className="min-w-0 truncate">{result.snippet}</span>
												</div>
											</div>
										</button>
									</div>
								);
							})}
						</div>
					) : (
						<div className="flex min-h-[var(--search-dialog-results-min-height)] items-center justify-center px-8 text-center text-sm text-muted-foreground">
							{hasQuery ? "没有找到匹配的会话或生成记录" : "输入关键词搜索会话标题和生成提示词"}
						</div>
					)}
				</div>
			</div>
		</div>,
		document.body,
	);
};

const loadStudioConversations = async (): Promise<StudioSearchRecord[]> => {
	const groups = await Promise.all(
		studioKindMetas.map(async (meta) => {
			const payload = await getGenerationConversations(
				meta.kind,
				defaultGenerationConversationScopeId,
				{ allScopes: true },
			);
			return payload.conversations.map((conversation) =>
				conversationRecord(conversation, meta.kind, meta.label, meta.icon),
			);
		}),
	);
	return groups.flat();
};

const conversationRecord = (
	conversation: GenerationConversation,
	kind: StudioTab,
	kindLabel: string,
	icon: LucideIcon,
): StudioSearchRecord => {
	const title = conversation.title?.trim() || "未命名会话";
	const latestPrompt = conversation.latestPrompt?.trim() ?? "";
	return {
		conversationId: conversation.id,
		conversationTitle: "",
		icon,
		key: `conversation:${conversation.id}`,
		kind,
		kindLabel,
		searchText: normalizeSearchText(`${title} ${latestPrompt}`),
		snippet: latestPrompt
			? createSnippet(latestPrompt, "")
			: `${conversation.taskCount} 条生成记录`,
		title,
		updatedAt: conversation.updatedAt,
	};
};

/**
 * 一条生成记录 → 一条可搜结果。
 *
 * 标题优先用资源名，其次提示词首行；只把「归属于某个会话」的记录挂到会话上，
 * 文档章节那种 scope 生成的记录没有会话可进，打开时落到对应 kind 的最近会话。
 */
const taskRecord = (
	task: GenerationTask,
	kindMetaByKind: Map<StudioTab, { icon: LucideIcon; label: string }>,
	conversationTitleById: Map<string, string>,
): StudioSearchRecord | null => {
	const meta = kindMetaByKind.get(task.kind as StudioTab);
	if (!meta) return null;
	const prompt = task.prompt?.trim() ?? "";
	const text = task.text?.trim() ?? "";
	const assetTitle = task.assetTitle?.trim() ?? "";
	const title = assetTitle || firstLine(prompt) || firstLine(text) || "生成记录";
	const sessionId = task.sessionId?.trim() ?? "";
	const conversationTitle = conversationTitleById.get(sessionId) ?? "";
	return {
		conversationId: conversationTitle ? sessionId : "",
		conversationTitle,
		icon: meta.icon,
		key: `task:${task.id}`,
		kind: task.kind as StudioTab,
		kindLabel: meta.label,
		searchText: normalizeSearchText(`${title} ${prompt} ${text}`),
		snippet: createSnippet(prompt || text || assetTitle, ""),
		title,
		updatedAt: task.updatedAt || task.createdAt,
	};
};

const scoreRecord = (
	record: StudioSearchRecord,
	query: string,
	group: ResultGroup,
): StudioSearchResult | null => {
	const title = normalizeSearchText(record.title);
	const titleIndex = title.indexOf(query);
	const searchIndex = record.searchText.indexOf(query);
	if (titleIndex === -1 && searchIndex === -1) return null;

	const titleScore = titleIndex === 0 ? 120 : titleIndex > 0 ? 90 : 0;
	const bodyScore = searchIndex >= 0 ? 45 : 0;
	return {
		...record,
		group,
		matchLabel: titleIndex >= 0 ? "标题匹配" : "提示词匹配",
		score: titleScore + bodyScore,
	};
};

const searchRecords = (
	records: StudioSearchRecord[],
	query: string,
	limit: number,
	group: ResultGroup,
): StudioSearchResult[] => {
	const normalizedQuery = normalizeSearchText(query);
	const sorted = [...records].sort(
		(first, second) => Date.parse(second.updatedAt) - Date.parse(first.updatedAt),
	);
	if (!normalizedQuery) {
		return sorted.slice(0, limit).map((record) => ({ ...record, group, matchLabel: "", score: 0 }));
	}
	return sorted
		.map((record) => scoreRecord(record, normalizedQuery, group))
		.filter((result): result is StudioSearchResult => Boolean(result))
		.sort(
			(first, second) =>
				second.score - first.score || Date.parse(second.updatedAt) - Date.parse(first.updatedAt),
		)
		.slice(0, limit);
};

const mergeResults = (
	conversations: StudioSearchResult[],
	tasks: StudioSearchResult[],
): StudioSearchResult[] => [...conversations, ...tasks];

const firstLine = (value: string) =>
	value
		.split("\n")
		.map((line) => line.trim())
		.find(Boolean) ?? "";

const normalizeSearchText = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase();

const createSnippet = (content: string, query: string) => {
	const normalizedContent = content.replace(/\s+/g, " ").trim();
	if (!normalizedContent) return "";
	if (!query) return truncateSnippet(normalizedContent);

	const index = normalizedContent.toLowerCase().indexOf(query);
	if (index === -1) return truncateSnippet(normalizedContent);

	const start = Math.max(index - 20, 0);
	const end = Math.min(index + query.length + 48, normalizedContent.length);
	const prefix = start > 0 ? "..." : "";
	const suffix = end < normalizedContent.length ? "..." : "";
	return `${prefix}${normalizedContent.slice(start, end)}${suffix}`;
};

const truncateSnippet = (content: string) =>
	content.length > 72 ? `${content.slice(0, 72)}...` : content;
