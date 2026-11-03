import { AgentQuickStarts } from "./AgentQuickStarts";
import { AgentAttentionInbox } from "./AgentAttentionInbox";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import useSWR, { mutate as mutateSWR } from "swr";
import {
	agentBackendsKey,
	agentRuntimeConfigCacheKey,
	getAgentBackends,
	getAgentRuntimeConfig,
	type AgentReference,
	type AgentRuntimeConfigPayload,
} from "@/domains/agent/api/agent";
import { composerDraftKey } from "@/domains/agent/lib/composer-drafts";
import {
	hasLoadedSop,
	hasLoadedSopInLatestTurn,
	useSopModeStore,
} from "@/domains/agent/lib/sop-mode";
import { uploadProjectAsset, type ProjectAsset } from "@/domains/workspace/api/project-assets";
import { getWorkspaceDocuments, workspaceDocumentsKey } from "@/domains/workspace/api/workspace";
import {
	type AgentComposerHandle,
	type AgentComposerState,
	type AgentComposerValue,
} from "@/domains/agent/components/AgentComposer";
import {
	AgentChatComposerForm,
	type ComposerContext,
} from "@/domains/agent/components/chat/AgentChatComposerForm";
import { AgentLivePlan } from "@/domains/agent/components/chat/AgentLivePlan";
import {
	buildRuntimeConfigSelection,
	getRuntimeConfigError,
	normalizeRuntimeConfigValue,
} from "@/domains/agent/components/chat/AgentRuntimeConfigControls";
import { listSkills, skillsKey } from "@/domains/settings/api/skills";
import { listPromptPacks, promptPacksKey } from "@/domains/settings/api/packs";
import { filterDisabledDefaultAliases } from "@/domains/settings/lib/skill-catalog";
import { buildAgentDisplayMetadata } from "@/domains/agent/lib/display-attachments";
import { openCommentsPromptFallback } from "@/domains/agent/lib/display-prompt";
import {
	createPendingAttachment,
	getAttachmentError,
	readAgentAttachment,
	type AgentAttachment,
} from "@/domains/agent/components/chat/AgentAttachments";
import { AgentTimeline } from "@/domains/agent/components/AgentTimeline";
import { PendingPermissionRequests } from "@/domains/agent/components/PendingPermissionRequests";
import { runAgentPrompt, stopAgentRun } from "@/domains/agent/lib/controller";
import {
	selectAgentComposerSeed,
	selectAgentIsRunning,
	selectAgentMessages,
	selectAgentRuntimeAlerts,
	selectConsumeAgentComposerSeed,
	useAgentStore,
	type AgentMessageMetadata,
} from "@/domains/agent/stores";
import {
	type AgentRuntimeConfigField,
	useAgentPersistenceStore,
} from "@/domains/agent/stores/persistence";
import {
	selectActiveDocumentOpenComments,
	type DocumentComment,
	useDocumentsStore,
} from "@/domains/documents/stores";
import { useProjectStore } from "@/domains/projects/stores";
import { useSettingsNavigationStore } from "@/lib/stores/settings";

interface AgentChatProps {
	projectId?: string | null;
	globalScope?: boolean;
	readOnly?: boolean;
}

export const AgentChat: React.FC<AgentChatProps> = ({
	projectId: routeProjectId,
	globalScope = false,
	readOnly = false,
}) => {
	const navigate = useNavigate();
	const [attachments, setAttachments] = useState<AgentAttachment[]>([]);
	const [composerContext, setComposerContext] = useState<ComposerContext>("default");
	const [composerState, setComposerState] = useState<AgentComposerState>({
		hasText: false,
		referenceCount: 0,
	});
	const [isStopping, setIsStopping] = useState(false);
	const [isSavingAttachments, setIsSavingAttachments] = useState(false);
	const [isFileDragActive, setIsFileDragActive] = useState(false);
	const dragDepth = useRef(0);
	const messages = useAgentStore(selectAgentMessages);
	const isRunning = useAgentStore(selectAgentIsRunning);
	const runtimeMode = useAgentStore((state) => state.runtimeMode);
	const isChatHydrating = useAgentStore((state) => state.isChatHydrating);
	// 当前对话的会话 id 决定草稿归属：切换会话时各自的草稿互不影响。
	const activeSessionId = useAgentStore((state) => state.sessionId);
	const runtimeAlerts = useAgentStore(selectAgentRuntimeAlerts);
	const composerSeed = useAgentStore(selectAgentComposerSeed);
	const consumeComposerSeed = useAgentStore(selectConsumeAgentComposerSeed);
	const projectComments = useDocumentsStore(selectActiveDocumentOpenComments);
	const activeCommentId = useDocumentsStore((state) => state.activeCommentId);
	const documentSelection = useDocumentsStore((state) => state.selection);
	const openComments = globalScope
		? []
		: activeCommentId
			? projectComments.filter((comment) => comment.id === activeCommentId)
			: projectComments;
	const activeDocumentId = useDocumentsStore((state) => state.activeDocumentId);
	const deleteComment = useDocumentsStore((state) => state.deleteComment);
	const storedProjectId = useProjectStore((state) => state.activeProjectId);
	const projectId = globalScope ? null : (routeProjectId ?? storedProjectId);
	const sopKey = projectId ? composerDraftKey(projectId, activeSessionId) : "";
	const storedSopMode = useSopModeStore((state) => (sopKey ? state.modes[sopKey] : undefined));
	const setSopMode = useSopModeStore((state) => state.setMode);
	const detectedSop = Boolean(
		!isChatHydrating && projectId && activeSessionId && hasLoadedSop(messages),
	);
	const sopUsedThisTurn = Boolean(
		!isChatHydrating && projectId && activeSessionId && hasLoadedSopInLatestTurn(messages),
	);
	const sopMode = storedSopMode ?? detectedSop;
	const persistedRuntimeConfig = useAgentPersistenceStore((state) =>
		projectId ? state.runtimeConfigByProject[projectId] : undefined,
	);
	const persistedRuntimeConfigDefaults = useAgentPersistenceStore(
		(state) => state.runtimeConfigDefaults,
	);
	const setRuntimeConfigValue = useAgentPersistenceStore((state) => state.setRuntimeConfigValue);
	const setSettingsTab = useSettingsNavigationStore((state) => state.setActiveTab);
	const composerRef = useRef<AgentComposerHandle>(null);
	const fileInputRef = useRef<HTMLInputElement>(null);
	const hasUploadingAttachment = attachments.some(
		(attachment) => attachment.status === "uploading",
	);
	const readyAttachments = uniqueAgentAttachments(
		attachments.filter((attachment) => attachment.status === "ready"),
	);
	const hasOpenComments = openComments.length > 0;
	const { data: agentBackends } = useSWR(agentBackendsKey, getAgentBackends, {
		revalidateOnFocus: true,
	});
	const activeBackendId = agentBackends?.activeId;
	const runtimeConfigKey =
		(globalScope || projectId) && activeBackendId
			? agentRuntimeConfigCacheKey(projectId, activeBackendId)
			: null;
	const {
		data: runtimeConfig,
		error: runtimeConfigError,
		isLoading: isRuntimeConfigLoading,
		isValidating: isRuntimeConfigValidating,
		mutate: retryRuntimeConfig,
	} = useSWR(runtimeConfigKey, () => getAgentRuntimeConfig(projectId, activeBackendId), {
		revalidateOnFocus: false,
		shouldRetryOnError: false,
	});
	const isAgentPersistenceHydrated = useAgentPersistenceHydrated();
	const resolvedRuntimeConfig =
		isAgentPersistenceHydrated &&
		!runtimeConfigError &&
		(!runtimeConfig?.backendId || runtimeConfig.backendId === activeBackendId)
			? runtimeConfig
			: undefined;
	const {
		data: resolvedSkillItems = [],
		error: skillsError,
		isLoading: isSkillsLoading,
	} = useSWR(skillsKey, listSkills, {
		revalidateOnFocus: true,
	});
	const {
		data: skillPacks = [],
		error: skillPacksError,
		isLoading: isSkillPacksLoading,
	} = useSWR(promptPacksKey, listPromptPacks, { revalidateOnFocus: true });
	const skillItems = useMemo(
		() => filterDisabledDefaultAliases(resolvedSkillItems, skillPacks),
		[resolvedSkillItems, skillPacks],
	);
	const sopAvailable = Boolean(
		projectId &&
		!isChatHydrating &&
		runtimeMode === "remote" &&
		!skillsError &&
		!skillPacksError &&
		!isSkillsLoading &&
		!isSkillPacksLoading &&
		skillItems.some((item) => item.name === "sop"),
	);
	const selectedModel = normalizeRuntimeConfigValue(
		resolvedRuntimeConfig?.model,
		persistedRuntimeConfig?.model ?? persistedRuntimeConfigDefaults.model ?? "",
	);
	const runtimeConfigForSelectedModel = runtimeConfigFilteredForSelectedModel(
		resolvedRuntimeConfig,
		selectedModel,
	);
	const selectedReasoning = normalizeRuntimeConfigValue(
		runtimeConfigForSelectedModel?.reasoning,
		persistedRuntimeConfig?.reasoning ?? persistedRuntimeConfigDefaults.reasoning ?? "",
	);
	const selectedPermission = normalizeRuntimeConfigValue(
		runtimeConfigForSelectedModel?.permission,
		persistedRuntimeConfig?.permission ?? persistedRuntimeConfigDefaults.permission ?? "",
	);
	const selectedSpeed = normalizeRuntimeConfigValue(
		runtimeConfigForSelectedModel?.speed,
		persistedRuntimeConfig?.speed ?? persistedRuntimeConfigDefaults.speed ?? "",
	);
	const canSubmit =
		Boolean(
			composerState.hasText ||
			composerState.referenceCount > 0 ||
			readyAttachments.length > 0 ||
			hasOpenComments,
		) &&
		!hasUploadingAttachment &&
		!isSavingAttachments &&
		(!sopMode || sopAvailable);

	useEffect(() => {
		if (sopKey && detectedSop && storedSopMode === undefined) setSopMode(sopKey, true);
	}, [detectedSop, setSopMode, sopKey, storedSopMode]);

	useEffect(() => {
		if (!composerSeed) return;
		setComposerContext(composerSeed.reference?.category === "reference" ? "reference" : "default");

		const applySeed = () => {
			const inserted = composerRef.current?.seed({
				reference: composerSeed.reference,
				text: composerSeed.text,
			});
			if (!inserted) return false;
			if (composerSeed.focus ?? true) composerRef.current?.focus();
			consumeComposerSeed();
			return true;
		};

		if (applySeed()) return;

		const timeout = window.setTimeout(applySeed, 50);
		return () => window.clearTimeout(timeout);
	}, [composerSeed, consumeComposerSeed]);

	const runPrompt = async () => {
		const composerValue = composerRef.current?.getValue() ?? {
			displaySegments: [],
			displayText: "",
			references: [],
			text: "",
		};
		const prompt = composerValue.text.trim();
		const displayText = composerValue.displayText.trim();
		const selectedSop = Boolean(
			projectId &&
			composerValue.displaySegments.some(
				(segment) => segment.type === "skill" && segment.name === "sop",
			),
		);
		if (
			(!prompt &&
				composerValue.references.length === 0 &&
				readyAttachments.length === 0 &&
				!hasOpenComments) ||
			isRunning ||
			hasUploadingAttachment ||
			isSavingAttachments ||
			(sopMode && !sopAvailable)
		) {
			return;
		}
		if (selectedSop && sopKey) setSopMode(sopKey, true);

		// The bubble shows exactly what the user composed: chips travel as
		// displaySegments and uploads as attachment cards, so the display prompt
		// carries no `@Title` prefixes and no skill instruction template.
		const pendingSend: PendingAttachmentSend = {
			displayPrompt: displayText || prompt || (hasOpenComments ? openCommentsPromptFallback : ""),
			displayMetadata: buildAgentDisplayMetadata(
				readyAttachments,
				composerValue.displaySegments,
				composerValue.references,
			),
			model: buildRuntimeConfigSelection(runtimeConfigForSelectedModel?.model, selectedModel),
			permission: buildRuntimeConfigSelection(
				runtimeConfigForSelectedModel?.permission,
				selectedPermission,
			),
			speed: buildRuntimeConfigSelection(runtimeConfigForSelectedModel?.speed, selectedSpeed),
			prompt,
			sopMode: sopMode || selectedSop,
			references: composerValue.references,
			selection:
				documentSelection && documentSelection.documentId === activeDocumentId
					? documentSelection.text
					: undefined,
			reasoning: buildRuntimeConfigSelection(
				runtimeConfigForSelectedModel?.reasoning,
				selectedReasoning,
			),
			comments: openComments,
		};

		if (readyAttachments.length > 0) {
			setIsSavingAttachments(true);
			try {
				if (globalScope) {
					pendingSend.references = uniqueAgentReferences([
						...pendingSend.references,
						...readyAttachments.map((attachment) => ({
							kind: "asset" as const,
							documentId: attachment.id,
							assetId: attachment.id,
							assetKind: attachment.kind,
							mimeType: attachment.mimeType,
							title: attachment.name,
							url: attachment.url,
						})),
					]);
				} else {
					const uploadedAssets = await Promise.all(
						readyAttachments.map((attachment) => uploadAttachmentAsset(attachment, projectId)),
					);
					await refreshProjectAssets(projectId);
					pendingSend.references = uniqueAgentReferences([
						...pendingSend.references,
						...uploadedAssets.map(projectAssetReference),
					]);
				}
			} catch (err) {
				useAgentStore
					.getState()
					.recordActivity(
						"runtime",
						"资料保存失败",
						err instanceof Error ? err.message : "附件写入资料失败。",
					);
				return;
			} finally {
				setIsSavingAttachments(false);
			}
		}

		await startAgentPrompt(pendingSend);
	};

	const startAgentPrompt = async (pendingSend: PendingAttachmentSend) => {
		const run = runAgentPrompt(pendingSend.prompt, {
			globalScope,
			displayMetadata: pendingSend.displayMetadata,
			displayPrompt: pendingSend.displayPrompt,
			model: pendingSend.model,
			comments: pendingSend.comments,
			selection: pendingSend.selection,
			references: pendingSend.references,
			reasoning: pendingSend.reasoning,
			permission: pendingSend.permission,
			speed: pendingSend.speed,
			sopMode: pendingSend.sopMode,
		});
		composerRef.current?.clear();
		setAttachments([]);
		setComposerContext("default");
		await run;
	};

	const stopRun = async () => {
		if (!isRunning || isStopping) return;
		setIsStopping(true);
		try {
			await stopAgentRun(projectId);
		} finally {
			setIsStopping(false);
		}
	};

	const addFiles = async (files: File[]) => {
		if (readOnly || files.length === 0) return;

		const nextAttachments = files.map(createPendingAttachment);
		setAttachments((items) => [...items, ...nextAttachments]);

		await Promise.all(
			files.map(async (file, index) => {
				const pending = nextAttachments[index];
				try {
					const attachment = await readAgentAttachment(file, pending.id, projectId);
					setAttachments((items) =>
						items.map((item) => (item.id === pending.id ? attachment : item)),
					);
				} catch (err) {
					setAttachments((items) =>
						items.map((item) =>
							item.id === pending.id
								? {
										...item,
										status: "error" as const,
										error: getAttachmentError(err),
									}
								: item,
						),
					);
				}
			}),
		);
	};

	const attachFiles = async (event: React.ChangeEvent<HTMLInputElement>) => {
		const files = Array.from(event.target.files ?? []);
		event.target.value = "";
		await addFiles(files);
	};

	const isFileDrag = (event: React.DragEvent<HTMLElement>) =>
		Array.from(event.dataTransfer?.types ?? []).includes("Files");

	const handleDragEnter = (event: React.DragEvent<HTMLElement>) => {
		if (readOnly || !isFileDrag(event)) return;
		event.preventDefault();
		dragDepth.current += 1;
		setIsFileDragActive(true);
	};

	const handleDragOver = (event: React.DragEvent<HTMLElement>) => {
		if (readOnly || !isFileDrag(event)) return;
		event.preventDefault();
		event.dataTransfer.dropEffect = "copy";
	};

	const handleDragLeave = (event: React.DragEvent<HTMLElement>) => {
		if (readOnly || !isFileDrag(event)) return;
		dragDepth.current = Math.max(0, dragDepth.current - 1);
		if (dragDepth.current === 0) setIsFileDragActive(false);
	};

	const handleDrop = (event: React.DragEvent<HTMLElement>) => {
		if (readOnly || !isFileDrag(event)) return;
		event.preventDefault();
		dragDepth.current = 0;
		setIsFileDragActive(false);
		void addFiles(Array.from(event.dataTransfer.files));
	};

	const updateRuntimeConfigValue = (field: AgentRuntimeConfigField, value: string) => {
		setRuntimeConfigValue(projectId, field, value);
	};

	const openRuntimeSettings = () => {
		setSettingsTab((agentBackends?.activeId ?? "codex") === "codex" ? "codex-access" : "api-keys");
		navigate("/settings");
	};

	const removeAttachment = (id: string) => {
		setAttachments((items) => items.filter((item) => item.id !== id));
	};

	const removeComment = (id: string) => {
		if (!activeDocumentId) return;
		deleteComment(activeDocumentId, id);
	};

	const submit = (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!canSubmit || isRunning) return;
		void runPrompt();
	};

	const handleComposerChange = (nextState: AgentComposerState) => {
		setComposerState(nextState);
		if (composerContext === "reference" && !nextState.hasText && nextState.referenceCount === 0) {
			setComposerContext("default");
		}
	};

	return (
		<section
			className="agent-chat-shell relative flex h-full min-h-0 flex-col bg-ide-panel"
			onDragEnter={handleDragEnter}
			onDragOver={handleDragOver}
			onDragLeave={handleDragLeave}
			onDrop={handleDrop}
		>
			<AgentAttentionInbox />
			{isFileDragActive ? (
				<div
					data-testid="agent-file-drop-overlay"
					className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-primary/10 text-sm font-medium text-primary"
				>
					松开上传附件
				</div>
			) : null}
			<div className="min-h-0 flex-1 overflow-hidden">
				{!readOnly &&
				!isChatHydrating &&
				!isRunning &&
				messages.length === 0 &&
				runtimeAlerts.length === 0 ? (
					<AgentQuickStarts globalScope={globalScope} />
				) : (
					<AgentTimeline
						className="h-full"
						messages={messages}
						isRunning={isRunning}
						isHydrating={isChatHydrating}
						runtimeAlerts={runtimeAlerts}
					/>
				)}
			</div>
			{!readOnly && <PendingPermissionRequests />}
			{!readOnly && <AgentLivePlan isRunning={isRunning} messages={messages} />}
			{readOnly ? (
				<p className="shrink-0 border-t border-border px-4 py-3 text-center text-xs text-muted-foreground">
					已归档会话 · 只读
				</p>
			) : (
				<AgentChatComposerForm
					attachments={attachments}
					canSubmit={canSubmit}
					composerContext={composerContext}
					composerRef={composerRef}
					disabled={readOnly || isRunning || isSavingAttachments}
					draftKey={composerDraftKey(projectId, activeSessionId)}
					readOnly={readOnly}
					globalScope={globalScope}
					fileInputRef={fileInputRef}
					isRuntimeConfigLoading={
						isRuntimeConfigLoading || isRuntimeConfigValidating || !isAgentPersistenceHydrated
					}
					isSkillsLoading={isSkillsLoading || isSkillPacksLoading}
					isStopping={isStopping}
					openComments={openComments}
					permissionValue={selectedPermission}
					reasoningValue={selectedReasoning}
					speedValue={selectedSpeed}
					runtimeConfig={runtimeConfigForSelectedModel}
					runtimeConfigErrorMessage={
						runtimeConfigError ? getRuntimeConfigError(runtimeConfigError) : ""
					}
					selectedModel={selectedModel}
					skillItems={skillItems}
					sopMode={sopMode}
					sopAvailable={sopAvailable}
					sopLoading={isChatHydrating || isSkillsLoading || isSkillPacksLoading}
					sopLocked={isChatHydrating}
					sopUsedThisTurn={sopUsedThisTurn}
					onSopModeChange={(enabled) => {
						if (sopKey) setSopMode(sopKey, enabled);
					}}
					skillsErrorMessage={skillsError || skillPacksError ? "Skill 列表加载失败" : ""}
					onAttachFiles={(event) => void attachFiles(event)}
					onComposerChange={handleComposerChange}
					onModelChange={(value) => updateRuntimeConfigValue("model", value)}
					onOpenRuntimeSettings={openRuntimeSettings}
					onPermissionChange={(value) => updateRuntimeConfigValue("permission", value)}
					onReasoningChange={(value) => updateRuntimeConfigValue("reasoning", value)}
					onSpeedChange={(value) => updateRuntimeConfigValue("speed", value)}
					onRemoveAttachment={removeAttachment}
					onRemoveComment={removeComment}
					onRetryRuntimeConfig={() => void retryRuntimeConfig()}
					onRunPrompt={() => void runPrompt()}
					onStopRun={() => void stopRun()}
					onSubmit={submit}
				/>
			)}
		</section>
	);
};

type RuntimeConfigSelection = ReturnType<typeof buildRuntimeConfigSelection>;

const OPENCODE_THINKING_FALLBACK_SOURCE = "opencodeThinkingFallback";

const runtimeConfigFilteredForSelectedModel = (
	config: AgentRuntimeConfigPayload | undefined,
	modelValue: string,
): AgentRuntimeConfigPayload | undefined => {
	if (!config?.reasoning || config.reasoning.source !== OPENCODE_THINKING_FALLBACK_SOURCE) {
		return config;
	}
	if (agentRuntimeModelSupportsOpenCodeThinking(modelValue)) return config;
	return {
		...config,
		reasoning: undefined,
	};
};

const agentRuntimeModelSupportsOpenCodeThinking = (value: string) => {
	const trimmed = value.trim();
	const separator = trimmed.indexOf("/");
	if (separator <= 0 || separator >= trimmed.length - 1) return false;
	const provider = trimmed.slice(0, separator).trim().toLowerCase();
	const model = trimmed
		.slice(separator + 1)
		.trim()
		.toLowerCase();
	switch (provider) {
		case "minimax-cn":
			return model.includes("minimax-m3");
		case "mediago":
			return model.includes("minimax-m3") || model.includes("minimax m3");
		default:
			return false;
	}
};

const useAgentPersistenceHydrated = () => {
	const [isHydrated, setIsHydrated] = useState(() =>
		useAgentPersistenceStore.persist.hasHydrated(),
	);

	useEffect(() => {
		if (useAgentPersistenceStore.persist.hasHydrated()) {
			setIsHydrated(true);
			return;
		}
		const unsubscribe = useAgentPersistenceStore.persist.onFinishHydration(() =>
			setIsHydrated(true),
		);
		void useAgentPersistenceStore.persist.rehydrate();
		return unsubscribe;
	}, []);

	return isHydrated;
};

interface PendingAttachmentSend {
	displayMetadata?: AgentMessageMetadata;
	displayPrompt: string;
	model: RuntimeConfigSelection;
	permission: RuntimeConfigSelection;
	prompt: string;
	sopMode: boolean;
	reasoning: RuntimeConfigSelection;
	speed: RuntimeConfigSelection;
	references: AgentComposerValue["references"];
	comments: DocumentComment[];
	selection?: string;
}

const uniqueAgentAttachments = (attachments: AgentAttachment[]) => {
	const seen = new Set<string>();
	return attachments.filter((attachment) => {
		const key = agentAttachmentFingerprint(attachment);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
};

const agentAttachmentFingerprint = (attachment: AgentAttachment) =>
	[
		attachment.name.trim().toLowerCase(),
		attachment.size,
		attachment.mimeType.trim().toLowerCase(),
		attachment.kind,
	].join("\u0000");

const uploadAttachmentAsset = async (attachment: AgentAttachment, projectId: string | null) => {
	if (!projectId) throw new Error("请先进入项目后再添加资料。");
	return uploadProjectAsset(projectId, attachment.file);
};

const refreshProjectAssets = async (projectId: string | null) => {
	if (!projectId) return;
	const state = await getWorkspaceDocuments(projectId);
	if (useProjectStore.getState().activeProjectId === projectId) {
		useDocumentsStore.getState().hydrateWorkspaceDocuments(state);
	}
	await mutateSWR(workspaceDocumentsKey(projectId));
};

const projectAssetReference = (asset: ProjectAsset): AgentReference => ({
	kind: "asset",
	documentId: asset.id,
	assetId: asset.id,
	assetKind: asset.kind,
	category: "reference",
	mimeType: asset.mimeType,
	title: asset.filename,
	url: new URL(asset.url, window.location.origin).toString(),
});

const uniqueAgentReferences = (references: AgentReference[]) => {
	const seen = new Set<string>();
	return references.filter((reference) => {
		const key =
			reference.kind === "asset"
				? `asset:${reference.assetId ?? reference.documentId}`
				: `${reference.documentId}:${reference.kind === "section" ? (reference.blockId ?? "") : ""}`;
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
};
