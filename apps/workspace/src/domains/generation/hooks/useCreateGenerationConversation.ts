import { useCallback, useRef, useState } from "react";
import { mutate as mutateSWR } from "swr";
import {
	createGenerationConversation,
	generationConversationsQueryKey,
} from "@/domains/generation/api/generation";
import {
	defaultStudioConversationKind,
	studioConversationGroups,
} from "@/domains/generation/lib/studio-kinds";
import { openGenerationConversationCreateDialog } from "@/domains/workspace/components/GenerationConversationCreateDialog";
import type { StudioTab } from "@/domains/workspace/components/ProjectNavigatorTypes";
import { useToast } from "@/hooks/useToast";

interface CreateGenerationConversationOptions {
	/** Called after the conversation is created; the caller owns navigation. */
	onCreated?: (kind: StudioTab, conversationId: string) => void;
	scopeId?: string;
}

/** Creates a generation conversation and leaves navigation to the caller. */
export const useCreateGenerationConversation = ({
	onCreated,
	scopeId = "studio",
}: CreateGenerationConversationOptions = {}) => {
	const toast = useToast();
	const creatingRef = useRef(false);
	const [isCreating, setIsCreating] = useState(false);

	const createConversation = useCallback(
		async (kind: StudioTab, title: string) => {
			const trimmedTitle = title.trim();
			if (!trimmedTitle || creatingRef.current) return null;

			creatingRef.current = true;
			setIsCreating(true);
			try {
				const conversation = await createGenerationConversation({
					kind,
					scopeId,
					title: trimmedTitle,
				});
				await mutateSWR(generationConversationsQueryKey(kind, scopeId));
				onCreated?.(kind, conversation.id);
				return conversation;
			} catch (err) {
				const message = err instanceof Error ? err.message : "创建会话失败。";
				toast.error("创建会话失败", { description: message });
				return null;
			} finally {
				creatingRef.current = false;
				setIsCreating(false);
			}
		},
		[onCreated, scopeId, toast],
	);

	const openCreateDialog = useCallback(
		async (initialKind: StudioTab = defaultStudioConversationKind) => {
			const result = await openGenerationConversationCreateDialog({
				groups: studioConversationGroups,
				initialKind,
			});
			if (!result) return null;
			return createConversation(result.kind, result.title);
		},
		[createConversation],
	);

	return { createConversation, isCreating, openCreateDialog };
};
