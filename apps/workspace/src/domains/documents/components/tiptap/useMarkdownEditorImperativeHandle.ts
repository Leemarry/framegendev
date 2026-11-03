import type React from "react";
import { useCallback, useImperativeHandle } from "react";
import type { Editor } from "@tiptap/react";
import type { DocumentRangeSelection } from "@/domains/agent/api/agent";
import type {
	MarkdownBlockDeltaOptions,
	MarkdownHybridEditorHandle,
} from "@/domains/documents/lib/editor-registry";
import {
	findTextNodeRange,
	findTopLevelBlockRangeByIndex,
	resolveReplacementMarkdown,
	resolveStreamingTarget,
} from "./ranges";
import type { StreamingBlockTarget } from "./types";

interface MarkdownEditorImperativeHandleOptions {
	documentId: string;
	editor: Editor | null;
	emittedMarkdownRef: React.MutableRefObject<string>;
	flushPendingMarkdownChange: () => void;
	isStreamingRef: React.MutableRefObject<boolean>;
	onChangeRef: React.MutableRefObject<(value: string) => void>;
	ref: React.ForwardedRef<MarkdownHybridEditorHandle>;
	streamingTargetRef: React.MutableRefObject<StreamingBlockTarget | null>;
}

export const useMarkdownEditorImperativeHandle = ({
	documentId,
	editor,
	emittedMarkdownRef,
	flushPendingMarkdownChange,
	isStreamingRef,
	onChangeRef,
	ref,
	streamingTargetRef,
}: MarkdownEditorImperativeHandleOptions) => {
	const applyBlockDelta = useCallback(
		(anchorText: string, content: string, options?: MarkdownBlockDeltaOptions) => {
			if (!editor) return false;

			const target = resolveStreamingTarget(editor, streamingTargetRef.current, anchorText);
			if (!target) return false;

			const blockRange = findTopLevelBlockRangeByIndex(editor.state.doc, target.blockIndex);
			if (!blockRange) return false;

			const replacementMarkdown = resolveReplacementMarkdown(editor, target, content, options);
			if (replacementMarkdown === null) return false;

			streamingTargetRef.current = target;
			const wasStreaming = isStreamingRef.current;
			isStreamingRef.current = true;
			const applied = editor.commands.insertContentAt(
				{ from: blockRange.from, to: blockRange.to },
				replacementMarkdown,
				{
					contentType: "markdown",
					errorOnInvalidContent: false,
					updateSelection: false,
				},
			);

			if (!applied) {
				isStreamingRef.current = wasStreaming;
				return false;
			}

			return true;
		},
		[editor, isStreamingRef, streamingTargetRef],
	);

	const commitBlockDelta = useCallback(() => {
		if (!editor || !isStreamingRef.current) return false;

		isStreamingRef.current = false;
		streamingTargetRef.current = null;
		const markdown = editor.getMarkdown();
		emittedMarkdownRef.current = markdown;
		onChangeRef.current(markdown);
		return true;
	}, [editor, emittedMarkdownRef, isStreamingRef, onChangeRef, streamingTargetRef]);

	const hasPendingBlockDelta = useCallback(() => isStreamingRef.current, [isStreamingRef]);

	const textMatches = useCallback(
		(query: string) => {
			const normalized = query.trim().toLowerCase();
			if (!editor || !normalized) return [] as Array<{ from: number; to: number }>;
			const matches: Array<{ from: number; to: number }> = [];
			editor.state.doc.descendants((node, position) => {
				if (!node.isText || !node.text) return;
				const text = node.text.toLowerCase();
				let index = text.indexOf(normalized);
				while (index >= 0) {
					matches.push({
						from: position + index,
						to: position + index + normalized.length,
					});
					index = text.indexOf(normalized, index + normalized.length);
				}
			});
			return matches;
		},
		[editor],
	);
	const selectTextMatch = useCallback(
		(query: string, index: number) => {
			const matches = textMatches(query);
			if (!matches.length) return 0;
			const target = matches[((index % matches.length) + matches.length) % matches.length];
			editor?.chain().setTextSelection(target).scrollIntoView().run();
			return matches.length;
		},
		[editor, textMatches],
	);

	const setStructuredSelection = useCallback(
		(selection: DocumentRangeSelection) => {
			if (!editor) return false;
			const quote = selection.quote?.trim();
			if (!quote) return false;
			const range = findTextNodeRange(editor.state.doc, quote);
			if (!range) return false;
			editor.commands.focus();
			editor.commands.setTextSelection(range);
			return true;
		},
		[editor],
	);

	useImperativeHandle(
		ref,
		() => ({
			documentId,
			applyBlockDelta,
			flushPendingChange: flushPendingMarkdownChange,
			setSelection: setStructuredSelection,
			selectTextMatch,
			commitBlockDelta,
			hasPendingBlockDelta,
		}),
		[
			applyBlockDelta,
			commitBlockDelta,
			documentId,
			flushPendingMarkdownChange,
			hasPendingBlockDelta,
			ref,
			selectTextMatch,
			setStructuredSelection,
		],
	);
};
