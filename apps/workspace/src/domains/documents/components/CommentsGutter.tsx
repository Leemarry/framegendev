import {
	Bot,
	Check,
	MessageSquarePlus,
	MessageSquare,
	PanelRightClose,
	PencilLine,
	Trash2,
	X,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAgentLayoutStore } from "@/lib/stores/agent-layout";
import { Button } from "@/shared/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/components/ui/tabs";
import { Textarea } from "@/shared/components/ui/textarea";
import { createDOMTextAnchorResolver } from "@/domains/documents/components/text-anchor-dom";
import { getOpenComments } from "@/domains/documents/lib/filters";
import { getEditorHandle } from "@/domains/documents/lib/editor-registry";
import { type DocumentComment, useDocumentsStore } from "@/domains/documents/stores";
import { useProjectStore } from "@/domains/projects/stores";
import { selectAgentIsRunning, useAgentStore } from "@/domains/agent/stores";
import { cn } from "@/shared/lib/utils";

const cardEstimateHeight = 112;
const editingCardEstimateHeight = 176;
const resolvedCardEstimateHeight = 96;
const pendingEmptyEstimateHeight = 144;
const pendingWithActionsEstimateHeight = 176;
const itemGap = 8;
const pendingCommentComposerSelector = "[data-pending-comment-composer]";
/** 卡片底边与面板底边保留的空白，避免长批注贴着底边而看不全。 */
export const gutterBottomGap = 20;
export const minimumCardHeight = 180;

/**
 * 卡片可用高度：面板高度减去卡片顶部偏移，再留出 `gutterBottomGap` 的空白。
 * 超出部分由卡片内部滚动，内容始终能看到最后一行。
 */
export const commentCardMaxHeight = (paneHeight: number, offsetTop: number) =>
	paneHeight > 0
		? Math.max(minimumCardHeight, paneHeight - offsetTop - gutterBottomGap)
		: undefined;

type CommentTab = "anchored" | "dangling";

export const CommentsGutter: React.FC = () => {
	const [activeTab, setActiveTab] = useState<CommentTab>("anchored");
	const [draft, setDraft] = useState("");
	const [editDraft, setEditDraft] = useState("");
	const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
	const [commentOffsets, setCommentOffsets] = useState<Record<string, number>>({});
	const [commentHeights, setCommentHeights] = useState<Record<string, number>>({});
	const [pendingOffset, setPendingOffset] = useState<number | null>(null);
	const [pendingHeight, setPendingHeight] = useState<number | null>(null);
	const [bodyTop, setBodyTop] = useState(0);
	const [bodyHeight, setBodyHeight] = useState(0);
	const [paneHeight, setPaneHeight] = useState(0);
	const [paneTop, setPaneTop] = useState(0);
	const bodyRef = useRef<HTMLDivElement>(null);
	const documents = useDocumentsStore((state) => state.documents);
	const activeDocumentId = useDocumentsStore((state) => state.activeDocumentId);
	const activeCommentId = useDocumentsStore((state) => state.activeCommentId);
	const documentProjectId = useDocumentsStore((state) => state.projectId);
	const pendingComment = useDocumentsStore((state) => state.pendingComment);
	const selection = useDocumentsStore((state) => state.selection);
	const showComments = useDocumentsStore((state) => state.showComments);
	const addComment = useDocumentsStore((state) => state.addComment);
	const clearPendingComment = useDocumentsStore((state) => state.clearPendingComment);
	const deleteComment = useDocumentsStore((state) => state.deleteComment);
	const resolveComment = useDocumentsStore((state) => state.resolveComment);
	const focusComment = useDocumentsStore((state) => state.focusComment);
	const setShowComments = useDocumentsStore((state) => state.setShowComments);
	const updateComment = useDocumentsStore((state) => state.updateComment);
	const agentIsRunning = useAgentStore(selectAgentIsRunning);
	const activeProjectId = useProjectStore((state) => state.activeProjectId);
	const setAgentTab = useAgentLayoutStore((state) => state.setTab);
	const activeDocument =
		documents.find((document) => document.id === activeDocumentId) ?? documents[0] ?? null;
	const comments = activeDocument?.comments ?? [];
	const openComments = useMemo(() => getOpenComments(comments), [comments]);
	const projectId = documentProjectId ?? activeProjectId;
	const anchoredComments = useMemo(
		() =>
			showComments && activeDocument
				? comments.filter((comment) => commentOffsets[comment.id] !== undefined)
				: [],
		[activeDocument, comments, commentOffsets, showComments],
	);
	const danglingComments = useMemo(
		() =>
			showComments && activeDocument
				? comments.filter((comment) => commentOffsets[comment.id] === undefined)
				: [],
		[activeDocument, comments, commentOffsets, showComments],
	);
	const activeCommentTab = activeCommentId
		? commentOffsets[activeCommentId] === undefined
			? "dangling"
			: "anchored"
		: null;
	const activePending =
		pendingComment && activeDocument && pendingComment.documentId === activeDocument.id
			? pendingComment
			: null;
	const activeSelection =
		selection && activeDocument && selection.documentId === activeDocument.id ? selection : null;
	const fallbackPendingTop = activePending ? activePending.y - bodyTop : null;
	const pendingBaseTop =
		activePending && fallbackPendingTop !== null ? (pendingOffset ?? fallbackPendingTop) : null;
	const pendingEstimatedHeight = draft.trim()
		? pendingWithActionsEstimateHeight
		: pendingEmptyEstimateHeight;
	const pendingLayoutHeight = pendingHeight ?? pendingEstimatedHeight;
	const { commentLayouts, pendingTop } = useMemo(
		() =>
			buildCommentLayouts(
				anchoredComments,
				commentOffsets,
				commentHeights,
				editingCommentId,
				pendingBaseTop,
				pendingLayoutHeight,
			),
		[
			anchoredComments,
			commentOffsets,
			commentHeights,
			editingCommentId,
			pendingBaseTop,
			pendingLayoutHeight,
		],
	);
	const contentHeight = Math.max(
		bodyHeight,
		pendingTop === null ? 0 : pendingTop + pendingLayoutHeight,
		...commentLayouts.map((item) => item.top + item.estimatedHeight),
	);

	const measureAnchors = useCallback(() => {
		const body = bodyRef.current;
		const editorRoot = document.querySelector<HTMLElement>(".tiptap-content");
		if (!body || !editorRoot) return;

		const rect = body.getBoundingClientRect();
		setBodyTop(rect.top);
		setBodyHeight(rect.height);
		const paneRect = body.parentElement?.getBoundingClientRect();
		setPaneHeight(paneRect?.height ?? rect.height);
		setPaneTop(paneRect ? rect.top - paneRect.top : 0);

		const anchorResolver = createDOMTextAnchorResolver(editorRoot);
		const nextOffsets: Record<string, number> = {};
		for (const comment of comments) {
			const anchorRect = anchorResolver.findRect(comment.anchor);
			if (anchorRect) {
				nextOffsets[comment.id] = anchorRect.top - rect.top;
			}
		}
		setCommentOffsets((current) => (sameOffsets(current, nextOffsets) ? current : nextOffsets));

		const nextHeights: Record<string, number> = {};
		for (const element of body.querySelectorAll<HTMLElement>("[data-comment-card-id]")) {
			const id = element.dataset.commentCardId;
			if (!id) continue;
			nextHeights[id] = element.getBoundingClientRect().height;
		}
		setCommentHeights((current) => (sameOffsets(current, nextHeights) ? current : nextHeights));

		const pendingAnchor = activePending
			? (activeSelection?.anchor ?? activePending.selection)
			: null;
		const pendingRect = pendingAnchor
			? anchorResolver.findRect(pendingAnchor, { fallbackToToken: true })
			: null;
		const nextPendingOffset = pendingRect ? pendingRect.top - rect.top : null;
		setPendingOffset((current) =>
			sameNullableOffset(current, nextPendingOffset) ? current : nextPendingOffset,
		);

		const pendingElement = body.querySelector<HTMLElement>(pendingCommentComposerSelector);
		const nextPendingHeight = pendingElement ? pendingElement.getBoundingClientRect().height : null;
		setPendingHeight((current) =>
			sameNullableOffset(current, nextPendingHeight) ? current : nextPendingHeight,
		);
	}, [activePending, activeSelection?.anchor, comments]);

	useEffect(() => {
		measureAnchors();
	}, [
		activeDocument?.content,
		activeTab,
		draft,
		editDraft,
		editingCommentId,
		measureAnchors,
		showComments,
	]);

	useEffect(() => {
		setDraft("");
	}, [activePending?.documentId, activePending?.selection, activePending?.y]);

	useEffect(() => {
		if (activePending) return;
		setPendingOffset(null);
		setPendingHeight(null);
	}, [activePending]);

	useEffect(() => {
		if (!editingCommentId) return;
		if (comments.some((comment) => comment.id === editingCommentId)) return;

		setEditingCommentId(null);
		setEditDraft("");
	}, [comments, editingCommentId]);

	useEffect(() => {
		setEditingCommentId(null);
		setEditDraft("");
	}, [activeDocument?.id]);

	useEffect(() => {
		if (showComments && activeCommentTab) setActiveTab(activeCommentTab);
	}, [activeCommentId, activeCommentTab, showComments]);

	useEffect(() => {
		let frame = 0;
		const scheduleMeasure = () => {
			window.cancelAnimationFrame(frame);
			frame = window.requestAnimationFrame(measureAnchors);
		};

		window.addEventListener("resize", scheduleMeasure);
		document.addEventListener("scroll", scheduleMeasure, true);
		const editor = document.querySelector<HTMLElement>("[data-document-scroll-container]");
		const observer = new MutationObserver(scheduleMeasure);
		if (editor) observer.observe(editor, { childList: true, characterData: true, subtree: true });
		const resizeObserver = new ResizeObserver(scheduleMeasure);
		if (editor) resizeObserver.observe(editor);
		if (bodyRef.current) resizeObserver.observe(bodyRef.current);
		scheduleMeasure();
		return () => {
			observer.disconnect();
			resizeObserver.disconnect();
			window.cancelAnimationFrame(frame);
			window.removeEventListener("resize", scheduleMeasure);
			document.removeEventListener("scroll", scheduleMeasure, true);
		};
	}, [measureAnchors, showComments, activeTab]);

	useEffect(() => {
		const body = bodyRef.current?.parentElement;
		if (!body || activeTab !== "anchored") return;
		const scrollDocument = (event: WheelEvent) => {
			if (event.ctrlKey) return;
			// 长批注卡片内部可滚动时让浏览器自己滚，不把滚轮转给正文编辑器。
			let node = event.target instanceof Element ? event.target : null;
			while (node && node !== body) {
				const canScroll =
					event.deltaY > 0
						? node.scrollTop + node.clientHeight < node.scrollHeight - 1
						: node.scrollTop > 0;
				if (node.scrollHeight > node.clientHeight + 1 && canScroll) return;
				node = node.parentElement;
			}
			const editor = document.querySelector<HTMLElement>("[data-document-scroll-container]");
			if (!editor) return;
			event.preventDefault();
			const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? editor.clientHeight : 1;
			editor.scrollTop += event.deltaY * unit;
		};
		body.addEventListener("wheel", scrollDocument, { passive: false });
		return () => body.removeEventListener("wheel", scrollDocument);
	}, [activeTab, showComments]);

	useEffect(() => {
		if (!showComments || !activeCommentId) return;
		if (activeTab !== "anchored") return;

		const item = commentLayouts.find((layout) => layout.comment.id === activeCommentId);
		if (!item) return;

		measureAnchors();
	}, [activeCommentId, activeTab, commentLayouts, measureAnchors, showComments]);

	useEffect(() => {
		if (!showComments || pendingTop === null) return;
		setActiveTab("anchored");
	}, [pendingTop, showComments]);

	useEffect(() => {
		if (!activePending) return;

		const clearPendingCommentOnOutsidePointer = (event: PointerEvent) => {
			const target = event.target;
			const element =
				target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
			if (element?.closest(pendingCommentComposerSelector)) return;

			setDraft("");
			clearPendingComment();
		};

		document.addEventListener("pointerdown", clearPendingCommentOnOutsidePointer, true);
		return () => {
			document.removeEventListener("pointerdown", clearPendingCommentOnOutsidePointer, true);
		};
	}, [activePending, clearPendingComment]);

	const submitPendingComment = () => {
		if (!activeDocument || !activePending || !draft.trim()) return;

		addComment(activeDocument.id, activePending.selection, draft);
		setDraft("");
		clearPendingComment();
	};

	const startEditingComment = (comment: DocumentComment) => {
		focusComment(comment.id);
		setEditingCommentId(comment.id);
		setEditDraft(comment.body);
	};

	const cancelEditingComment = () => {
		setEditingCommentId(null);
		setEditDraft("");
	};

	const submitCommentEdit = (event: React.FormEvent<HTMLFormElement>, comment: DocumentComment) => {
		event.preventDefault();
		if (!activeDocument || !editDraft.trim()) return;

		updateComment(activeDocument.id, comment.id, editDraft);
		setEditingCommentId(null);
		setEditDraft("");
		focusComment(comment.id);
	};

	const focusCommentInEditor = useCallback(
		(comment: DocumentComment) => {
			focusComment(comment.id);
			getEditorHandle()?.setSelection({
				blockId: "",
				range: { start: 0, end: 0 },
				quote: comment.anchor.quote || comment.anchorText,
			});
		},
		[focusComment],
	);

	const openCommentsInAgent = (comment?: DocumentComment) => {
		if (agentIsRunning || openComments.length === 0 || !projectId || !activeDocument) return;

		focusComment(comment?.id ?? null);
		setAgentTab("agent");
		useAgentStore.getState().seedComposer({ text: "按照评论修改", focus: true });
	};

	if (!showComments) {
		return null;
	}

	return (
		<aside
			aria-label="文档批注"
			className="document-comments-rail absolute inset-y-0 right-0 z-30 flex h-full min-h-0 max-w-full shrink-0 flex-col bg-ide-editor text-foreground shadow-lg md:static md:shadow-none"
		>
			<Tabs
				value={activeTab}
				onValueChange={(value) => setActiveTab(value as CommentTab)}
				className="flex min-h-0 flex-1 flex-col"
			>
				<header aria-label="批注工具栏" className="flex h-14 shrink-0 items-start gap-2 px-4 pt-4">
					<TabsList aria-label="批注分类" className="h-7 shrink-0">
						<TabsTrigger value="anchored">正文 {anchoredComments.length}</TabsTrigger>
						<TabsTrigger value="dangling">悬空 {danglingComments.length}</TabsTrigger>
					</TabsList>
					<Button
						type="button"
						size="sm"
						className="ml-auto h-8 shrink-0 rounded-sm px-2.5"
						disabled={agentIsRunning || openComments.length === 0}
						onClick={() => openCommentsInAgent()}
						title={agentIsRunning ? "智能体运行中" : `提交 ${openComments.length} 条未解决批注`}
					>
						<Bot />
						<span>交给 Agent</span>
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						className="size-7 shrink-0"
						aria-label="隐藏批注"
						onClick={() => setShowComments(false)}
					>
						<PanelRightClose />
					</Button>
				</header>
				<TabsContent
					forceMount
					value="anchored"
					className="relative mt-0 min-h-0 flex-1 overflow-hidden px-4 py-4 data-[state=inactive]:hidden"
				>
					<div
						ref={bodyRef}
						className="relative h-full w-full max-w-96"
						style={{ minHeight: contentHeight }}
					>
						{activePending && pendingTop !== null ? (
							<PendingCommentInput
								body={draft}
								selection={activePending.selection}
								top={pendingTop}
								onCancel={() => {
									setDraft("");
									clearPendingComment();
								}}
								onChange={setDraft}
								onSubmit={submitPendingComment}
							/>
						) : null}

						{commentLayouts.map(({ comment, top }) => (
							<CommentCard
								key={comment.id}
								comment={comment}
								editBody={editDraft}
								editing={editingCommentId === comment.id}
								focused={activeCommentId === comment.id}
								top={top}
								maxHeight={commentCardMaxHeight(paneHeight, paneTop + top)}
								onCancelEdit={cancelEditingComment}
								onDelete={() => {
									if (editingCommentId === comment.id) cancelEditingComment();
									if (activeDocument) deleteComment(activeDocument.id, comment.id);
								}}
								onEditBodyChange={setEditDraft}
								onFocus={() => focusCommentInEditor(comment)}
								onSendToAgent={() => openCommentsInAgent(comment)}
								onResolve={() => activeDocument && resolveComment(activeDocument.id, comment.id)}
								onSaveEdit={(event) => submitCommentEdit(event, comment)}
								onStartEdit={() => startEditingComment(comment)}
							/>
						))}

						{!activePending && anchoredComments.length === 0 ? (
							<CommentEmptyState>暂无正文批注。</CommentEmptyState>
						) : null}
					</div>
				</TabsContent>
				<TabsContent value="dangling" className="mt-0 min-h-0 flex-1 overflow-y-auto px-4 py-4">
					<div className="h-full w-full max-w-96 space-y-3">
						{danglingComments.map((comment) => (
							<CommentCard
								key={comment.id}
								comment={comment}
								editBody={editDraft}
								editing={editingCommentId === comment.id}
								focused={activeCommentId === comment.id}
								onCancelEdit={cancelEditingComment}
								onDelete={() => {
									if (editingCommentId === comment.id) cancelEditingComment();
									if (activeDocument) deleteComment(activeDocument.id, comment.id);
								}}
								onEditBodyChange={setEditDraft}
								onFocus={() => focusCommentInEditor(comment)}
								onSendToAgent={() => openCommentsInAgent(comment)}
								onResolve={() => activeDocument && resolveComment(activeDocument.id, comment.id)}
								onSaveEdit={(event) => submitCommentEdit(event, comment)}
								onStartEdit={() => startEditingComment(comment)}
							/>
						))}
						{danglingComments.length === 0 ? (
							<CommentEmptyState>暂无悬空批注。</CommentEmptyState>
						) : null}
					</div>
				</TabsContent>
			</Tabs>
		</aside>
	);
};

const CommentEmptyState = ({ children }: { children: React.ReactNode }) => (
	<div className="flex h-full min-h-48 flex-col items-center justify-center gap-4 text-muted-foreground">
		<div className="flex size-16 items-center justify-center rounded-full bg-muted">
			<MessageSquare className="size-8 stroke-1" aria-hidden="true" />
		</div>
		<p className="text-sm">{children}</p>
	</div>
);

interface PendingCommentInputProps {
	body: string;
	selection: string;
	top: number;
	onCancel: () => void;
	onChange: (body: string) => void;
	onSubmit: () => void;
}

const PendingCommentInput: React.FC<PendingCommentInputProps> = ({
	body,
	selection,
	top,
	onCancel,
	onChange,
	onSubmit,
}) => (
	<form
		data-pending-comment-composer=""
		onSubmit={(event) => {
			event.preventDefault();
			onSubmit();
		}}
		className="absolute inset-x-0 overflow-hidden rounded-sm border border-border bg-ide-editor shadow-lg"
		style={{ top }}
	>
		<div className="h-1 bg-primary" />
		<div className="p-3">
			<div className="mb-3 flex items-start gap-2">
				<div className="mt-1 h-7 w-0.5 shrink-0 rounded-sm bg-border" />
				<p className="line-clamp-2 text-sm leading-6 text-muted-foreground">{selection}</p>
			</div>
			<Textarea
				value={body}
				onChange={(event) => onChange(event.target.value)}
				onKeyDown={(event) => {
					if (event.key !== "Enter" || event.shiftKey) return;

					event.preventDefault();
					onSubmit();
				}}
				placeholder="输入评论"
				className="min-h-14 resize-none rounded-sm border-primary bg-background text-sm shadow-none"
				autoFocus
			/>
			{body.trim() ? (
				<div className="mt-2 flex justify-end gap-1.5">
					<Button
						type="button"
						variant="ghost"
						size="sm"
						className="h-7 rounded-sm px-2"
						onClick={onCancel}
						aria-label="取消评论"
					>
						<X />
					</Button>
					<Button type="submit" size="sm" className="h-7 rounded-sm px-2">
						<MessageSquarePlus />
						<span>评论</span>
					</Button>
				</div>
			) : null}
		</div>
	</form>
);

interface CommentCardProps {
	comment: DocumentComment;
	editBody: string;
	editing: boolean;
	focused: boolean;
	top?: number;
	/** 卡片最大高度；超出部分在卡片内部滚动，避免长批注被面板底边裁掉。 */
	maxHeight?: number;
	onCancelEdit: () => void;
	onDelete: () => void;
	onEditBodyChange: (body: string) => void;
	onFocus: () => void;
	onResolve: () => void;
	onSaveEdit: (event: React.FormEvent<HTMLFormElement>) => void;
	onSendToAgent: () => void;
	onStartEdit: () => void;
}

const CommentCard: React.FC<CommentCardProps> = ({
	comment,
	editBody,
	editing,
	focused,
	top,
	maxHeight,
	onCancelEdit,
	onDelete,
	onEditBodyChange,
	onFocus,
	onResolve,
	onSaveEdit,
	onSendToAgent,
	onStartEdit,
}) => (
	<article
		data-comment-card-id={comment.id}
		role={editing ? undefined : "button"}
		tabIndex={editing ? undefined : 0}
		className={cn(
			"flex flex-col rounded-lg border border-border bg-card p-3 text-xs shadow-sm transition-[box-shadow,border-color]",
			top !== undefined && "absolute inset-x-0",
			!editing && "cursor-pointer",
			focused && "border-primary shadow-lg",
			comment.resolved && "opacity-75",
		)}
		style={top !== undefined || maxHeight !== undefined ? { top, maxHeight } : undefined}
		onClick={editing ? undefined : onFocus}
		onKeyDown={(event) => {
			if (editing) return;
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				onFocus();
			}
		}}
	>
		<p className="line-clamp-2 shrink-0 leading-5 text-muted-foreground">{comment.anchorText}</p>
		{editing ? (
			<form
				className="mt-1.5 min-h-0 overflow-y-auto"
				onSubmit={onSaveEdit}
				onClick={(event) => event.stopPropagation()}
			>
				<Textarea
					value={editBody}
					onChange={(event) => onEditBodyChange(event.target.value)}
					className="min-h-16 resize-none rounded-sm text-xs shadow-none"
					autoFocus
				/>
				<div className="mt-2 flex items-center justify-between gap-2">
					<span className="text-caption text-muted-foreground">{getCommentMetaLabel(comment)}</span>
					<div className="flex items-center gap-1.5">
						<Button
							type="button"
							variant="ghost"
							size="sm"
							className="h-7 rounded-sm px-2 text-xs"
							onClick={onCancelEdit}
						>
							<X />
							<span>取消</span>
						</Button>
						<Button
							type="submit"
							size="sm"
							className="h-7 rounded-sm px-2 text-xs"
							disabled={!editBody.trim() || editBody.trim() === comment.body.trim()}
						>
							<Check />
							<span>保存</span>
						</Button>
					</div>
				</div>
			</form>
		) : (
			<div className="mt-1.5 min-h-0 overflow-y-auto">
				<p className="whitespace-pre-wrap leading-5 text-foreground">{comment.body}</p>
			</div>
		)}
		{editing ? null : (
			<div className="mt-2 flex shrink-0 items-center justify-between gap-2">
				<span className="text-caption text-muted-foreground">{getCommentMetaLabel(comment)}</span>
				<div className="flex items-center gap-1">
					<Button
						type="button"
						variant="ghost"
						size="icon"
						className="size-7 rounded-sm"
						aria-label="将此批注交给 Agent"
						title="将此批注交给 Agent"
						disabled={comment.resolved}
						onClick={(event) => {
							event.stopPropagation();
							onSendToAgent();
						}}
					>
						<Bot />
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						className="size-7 rounded-sm"
						aria-label={comment.resolved ? "批注已解决" : "标记为已解决"}
						title={comment.resolved ? "批注已解决" : "标记为已解决"}
						disabled={comment.resolved}
						onClick={(event) => {
							event.stopPropagation();
							onResolve();
						}}
					>
						<Check />
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						className="size-7 rounded-sm"
						aria-label="编辑"
						title="编辑"
						onClick={(event) => {
							event.stopPropagation();
							onStartEdit();
						}}
					>
						<PencilLine />
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						className="size-7 rounded-sm"
						aria-label="删除"
						title="删除"
						onClick={(event) => {
							event.stopPropagation();
							onDelete();
						}}
					>
						<Trash2 />
					</Button>
				</div>
			</div>
		)}
	</article>
);

const getCommentMetaLabel = (comment: DocumentComment) =>
	comment.resolved
		? "已解决"
		: new Date(comment.createdAt).toLocaleTimeString("zh-CN", {
				hour: "2-digit",
				minute: "2-digit",
			});

interface CommentLayout {
	baseTop: number;
	comment: DocumentComment;
	estimatedHeight: number;
	top: number;
}

interface LayoutResult {
	commentLayouts: CommentLayout[];
	pendingTop: number | null;
}

type LayoutItem =
	| {
			baseTop: number;
			comment: DocumentComment;
			estimatedHeight: number;
			sortKey: string;
			type: "comment";
	  }
	| {
			baseTop: number;
			estimatedHeight: number;
			sortKey: string;
			type: "pending";
	  };

const buildCommentLayouts = (
	comments: DocumentComment[],
	commentOffsets: Record<string, number>,
	commentHeights: Record<string, number>,
	editingCommentId: string | null,
	pendingBaseTop: number | null,
	pendingHeight: number,
): LayoutResult => {
	let nextTop = Number.NEGATIVE_INFINITY;
	let pendingTop: number | null = null;
	const commentLayouts: CommentLayout[] = [];
	const items: LayoutItem[] = comments.flatMap((comment) => {
		const offset = commentOffsets[comment.id];
		if (offset === undefined) return [];
		const fallbackHeight =
			comment.id === editingCommentId
				? editingCardEstimateHeight
				: comment.resolved
					? resolvedCardEstimateHeight
					: cardEstimateHeight;
		return {
			baseTop: offset,
			comment,
			estimatedHeight: commentHeights[comment.id] ?? fallbackHeight,
			sortKey: comment.createdAt,
			type: "comment",
		};
	});

	if (pendingBaseTop !== null) {
		items.push({
			baseTop: pendingBaseTop,
			estimatedHeight: pendingHeight,
			sortKey: "",
			type: "pending",
		});
	}

	for (const item of items.sort(sortLayoutItems)) {
		const top = Math.max(item.baseTop, nextTop);
		nextTop = top + item.estimatedHeight + itemGap;

		if (item.type === "pending") {
			pendingTop = top;
			continue;
		}

		commentLayouts.push({
			baseTop: item.baseTop,
			comment: item.comment,
			estimatedHeight: item.estimatedHeight,
			top,
		});
	}

	return { commentLayouts, pendingTop };
};

const sortLayoutItems = (first: LayoutItem, second: LayoutItem) =>
	first.baseTop - second.baseTop ||
	layoutItemRank(first) - layoutItemRank(second) ||
	first.sortKey.localeCompare(second.sortKey);

const layoutItemRank = (item: LayoutItem) => (item.type === "comment" ? 0 : 1);

const sameOffsets = (first: Record<string, number>, second: Record<string, number>) => {
	const firstKeys = Object.keys(first);
	const secondKeys = Object.keys(second);
	if (firstKeys.length !== secondKeys.length) return false;

	return firstKeys.every((key) => Math.abs((first[key] ?? 0) - (second[key] ?? 0)) < 0.5);
};

const sameNullableOffset = (first: number | null, second: number | null) => {
	if (first === null || second === null) return first === second;
	return Math.abs(first - second) < 0.5;
};
