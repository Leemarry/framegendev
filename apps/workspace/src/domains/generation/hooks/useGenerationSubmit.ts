import type React from "react";
import { useCallback, useState } from "react";
import type { KeyedMutator } from "swr";
import { mutate as mutateSWR } from "swr";
import type { MediaAsset, MediaAssetsResponse } from "@/domains/workspace/api/media";
import type {
	GenerationFamily,
	GenerationContentSourceRef,
	GenerationKind,
	GenerationMessageRequest,
	GenerationMessageResponse,
	GenerationNotificationOpenTarget,
	GenerationReferenceBinding,
	GenerationRoute,
	GenerationTasksResponse,
	GenerationVersion,
} from "@/domains/generation/api/generation";
import {
	createGenerationConversation,
	generationConversationsQueryKey,
	generationTasksQueryKey,
	sendPromptOptimizedGenerationMessage,
	sendGenerationMessage,
	streamGenerationText,
} from "@/domains/generation/api/generation";
import type { GenerationTaskType } from "@/domains/generation/lib/prompt-categories";
import { analytics, AnalyticsEvent } from "@/shared/analytics";
import { errorMessage } from "@/shared/lib/error-message";
import {
	applySoftFirstFrame,
	withSoftFirstFrameOptimization,
	type SoftFirstFrame,
} from "../lib/generation-reference-continuity";
import { buildGenerationReferenceMedia } from "../lib/generation-reference-media";
import {
	generationParamsWithRequestDetails,
	generatedAssetsIncludeMediaAssets,
	maxReferenceUrlsForRoute,
	messageFromResponse,
	notifySubmitCallback,
	promptWithExtraContext,
	referenceAssetsFromInputs,
	resolveGenerationExtraValue,
	userMessageID,
	userRequestDetails,
	assistantGenerationDetails,
	type ChatMessage,
	type ChatMessageDetail,
	type GenerationExtraValue,
} from "./useGenerationWorkspace.helpers";

export interface GenerationSubmitStartEvent {
	kind: GenerationKind;
	localMessageId: string;
	prompt: string;
}

export interface GenerationSubmitResponseEvent {
	kind: GenerationKind;
	localMessageId: string;
	response: GenerationMessageResponse;
}

export interface GenerationSubmitFailureEvent {
	kind: GenerationKind;
	localMessageId: string;
	message: string;
}

export interface GenerationSubmitOverrides {
	assetTitle?: string | null;
	documentContext?: GenerationMessageRequest["documentContext"] | null;
	extraPrompt?: string;
	notificationTarget?: GenerationNotificationOpenTarget | null;
	prompt?: string;
	promptOptimization?: GenerationMessageRequest["promptOptimization"];
	projectStyle?: GenerationMessageRequest["projectStyle"];
	/** 追加提示词：服务端在优化结果之后原样拼上，不进入改写。 */
	promptSupplements?: GenerationMessageRequest["promptSupplements"];
	requestDetails?: ChatMessageDetail[];
	referenceAssetIds?: string[];
	referenceBindings?: GenerationReferenceBinding[];
	referenceUrls?: string[];
	referenceMedia?: GenerationMessageRequest["referenceMedia"];
	/** 软首帧：只在提示词里声明“第 1 张是上一镜尾帧”，不新增任何请求字段。 */
	softFirstFrame?: SoftFirstFrame | null;
	resetPrompt?: boolean;
	sectionId?: string | null;
	selectedFamily?: GenerationFamily;
	selectedParams?: Record<string, unknown>;
	selectedRoute?: GenerationRoute;
	selectedVersion?: GenerationVersion;
	sourceRefs?: GenerationContentSourceRef[];
	taskType?: GenerationTaskType;
}

export const generationRequestPrompt = ({
	extraPrompt,
	prompt,
	useRawPrompt = false,
}: {
	extraPrompt: string;
	prompt: string;
	useRawPrompt?: boolean;
}) => {
	if (useRawPrompt) return prompt;
	return promptWithExtraContext(prompt, extraPrompt);
};

const promptOptimizedGenerationRefreshDelaysMs = [1_000, 3_000, 8_000];

const schedulePromptOptimizedGenerationRefresh = (refresh: () => void) => {
	for (const delayMs of promptOptimizedGenerationRefreshDelaysMs) {
		window.setTimeout(refresh, delayMs);
	}
};

const refreshPromptOptimizationTasks = ({
	mediaAssetProjectId,
	mutateProjectGenerationTasks,
	optimization,
	scopeId,
}: {
	mediaAssetProjectId: string;
	mutateProjectGenerationTasks: (kind: GenerationKind) => void;
	optimization: GenerationMessageRequest["promptOptimization"];
	scopeId?: string;
}) => {
	if (!optimization) return;
	const optimizationRequest = optimization as GenerationMessageRequest["promptOptimization"] & {
		sessionId?: string;
		scopeId?: string;
		projectId?: string;
	};
	const optimizationConversationId = optimizationRequest.sessionId?.trim() || null;
	const optimizationScopeId = optimizationRequest.scopeId?.trim() || scopeId;
	const optimizationProjectId = optimizationRequest.projectId?.trim() || mediaAssetProjectId;
	void mutateSWR(
		generationTasksQueryKey(
			optimizationConversationId,
			"text",
			optimizationScopeId,
			optimizationProjectId,
		),
	);
	void mutateSWR(generationConversationsQueryKey("text", optimizationScopeId));
	void mutateSWR(generationConversationsQueryKey("text", "", { allScopes: true }));
	mutateProjectGenerationTasks("text");
};

interface UseGenerationSubmitOptions {
	assetTitle?: string | null;
	conversationId?: string | null;
	effectiveReferenceAssetIds: string[];
	effectiveReferenceBindings: GenerationReferenceBinding[];
	effectiveReferenceUrls: string[];
	documentContext?: GenerationMessageRequest["documentContext"] | null;
	documentContextInitialPrompt?: string;
	extraPrompt: GenerationExtraValue<string>;
	mediaAssetProjectId: string;
	mediaAssets: MediaAsset[];
	mutateMediaAssets: KeyedMutator<MediaAssetsResponse>;
	mutateProjectGenerationTasks: (kind: GenerationKind) => void;
	mutateTasks: KeyedMutator<GenerationTasksResponse>;
	notificationTarget?: GenerationNotificationOpenTarget | null;
	conversationTitle?: string | null;
	onSubmitError?: (message: string) => void;
	onSubmitFailure?: (event: GenerationSubmitFailureEvent) => void;
	onSubmitResponse?: (event: GenerationSubmitResponseEvent) => void;
	onSubmitStart?: (event: GenerationSubmitStartEvent) => void;
	onSubmitSuccess?: (kind: GenerationKind) => void;
	rememberSelectedModel?: () => void;
	prompt: string;
	promptRef?: React.MutableRefObject<string>;
	sourceRefs?: GenerationContentSourceRef[];
	requireConversation?: boolean;
	resolvedConversationScopeId?: string;
	sectionId?: string;
	softFirstFrame?: SoftFirstFrame | null;
	taskType?: GenerationTaskType;
	selectedFamily: GenerationFamily;
	selectedParams: Record<string, unknown>;
	selectedRoute: GenerationRoute;
	selectedVersion: GenerationVersion;
	setActiveEntryId: (next: React.SetStateAction<string | null>) => void;
	setError: (message: string | null) => void;
	setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
	setPrompt: React.Dispatch<React.SetStateAction<string>>;
	useRawPrompt?: boolean;
}

export const useGenerationSubmit = ({
	conversationId,
	conversationTitle,
	documentContext,
	documentContextInitialPrompt,
	effectiveReferenceAssetIds,
	effectiveReferenceBindings,
	effectiveReferenceUrls,
	extraPrompt,
	mediaAssetProjectId,
	mediaAssets,
	mutateMediaAssets,
	mutateProjectGenerationTasks,
	mutateTasks,
	notificationTarget,
	onSubmitError,
	onSubmitFailure,
	onSubmitResponse,
	onSubmitStart,
	onSubmitSuccess,
	rememberSelectedModel,
	prompt,
	promptRef,
	sourceRefs = [],
	requireConversation = false,
	resolvedConversationScopeId,
	sectionId,
	softFirstFrame,
	taskType = "studio",
	selectedFamily,
	selectedParams,
	selectedRoute,
	selectedVersion,
	setActiveEntryId,
	setError,
	setMessages,
	setPrompt,
	useRawPrompt = false,
	assetTitle,
}: UseGenerationSubmitOptions) => {
	const [activeSubmitCount, setActiveSubmitCount] = useState(0);
	const isSubmitting = activeSubmitCount > 0;

	const submitGeneration = useCallback(
		async (overrides: GenerationSubmitOverrides = {}) => {
			const promptInput = overrides.prompt ?? promptRef?.current ?? prompt;
			const nextPrompt = promptInput.trim();
			let requestReferenceAssetIds = (
				overrides.referenceAssetIds ?? effectiveReferenceAssetIds
			).slice();
			const requestReferenceBindings = overrides.referenceBindings ?? effectiveReferenceBindings;
			let requestReferenceUrls = (overrides.referenceUrls ?? effectiveReferenceUrls).slice();
			const requestNotificationTarget = overrides.notificationTarget ?? notificationTarget;
			const requestSectionId = overrides.sectionId ?? sectionId;
			const requestTaskType = overrides.taskType ?? taskType;
			const requestDocumentContext = overrides.documentContext ?? documentContext;
			const requestAssetTitle = (overrides.assetTitle ?? assetTitle)?.trim() ?? "";
			const requestDocumentId = requestDocumentContext?.documentId?.trim() ?? "";
			const requestRoute = overrides.selectedRoute ?? selectedRoute;
			const requestFamilyId = overrides.selectedFamily?.id ?? selectedFamily.id;
			const requestVersionId = overrides.selectedVersion?.id ?? selectedVersion.id;
			const requestSelectedParams = overrides.selectedParams ?? selectedParams;
			const requestSourceRefs = overrides.sourceRefs ?? sourceRefs;
			const builtReferenceMedia = buildGenerationReferenceMedia({
				referenceUrls: requestReferenceUrls,
				referenceAssetIds: requestReferenceAssetIds,
				mediaAssets,
				sources: overrides.referenceMedia,
				referenceBindings: requestReferenceBindings,
				kind: requestRoute.kind,
				params: requestRoute.params,
				videoMode: requestSelectedParams.videoMode,
			});
			// 软首帧只调整顺序：喂给上游的第一张必须是提示词里点名的“上一镜尾帧”。
			const softFirstFrameApplication = applySoftFirstFrame({
				soft: overrides.softFirstFrame ?? softFirstFrame,
				route: requestRoute,
				referenceAssetIds: requestReferenceAssetIds,
				referenceUrls: requestReferenceUrls,
				referenceMedia: builtReferenceMedia,
				assetUrl: (assetId) => mediaAssets.find((asset) => asset.id === assetId)?.url,
			});
			if (softFirstFrameApplication.applied) {
				requestReferenceAssetIds = softFirstFrameApplication.referenceAssetIds;
				requestReferenceUrls = softFirstFrameApplication.referenceUrls;
			}
			const requestReferenceMedia = softFirstFrameApplication.referenceMedia;
			const requestReferenceCount = Math.max(
				requestReferenceUrls.length + requestReferenceAssetIds.length,
				requestReferenceMedia.length,
			);
			const hasReferenceInput =
				requestReferenceCount > 0 ||
				requestReferenceMedia.length > 0 ||
				requestReferenceBindings.length > 0;
			const referenceCapability =
				requestRoute.referenceCapability ??
				(requestRoute.supportsReferenceUrls ? "supported" : "unsupported");
			if (hasReferenceInput && referenceCapability === "unsupported") {
				const message = "当前模型不支持参考媒体，无法保证参考人物一致。";
				setError(message);
				notifySubmitCallback(onSubmitFailure, {
					kind: requestRoute.kind,
					localMessageId: "",
					message,
				});
				return;
			}
			const maxReferenceUrls = maxReferenceUrlsForRoute(requestRoute);
			if (maxReferenceUrls && requestReferenceCount > maxReferenceUrls) {
				const message = `当前模型最多支持 ${maxReferenceUrls} 个参考素材。`;
				setError(message);
				notifySubmitCallback(onSubmitFailure, {
					kind: requestRoute.kind,
					localMessageId: "",
					message,
				});
				return;
			}
			const shouldResolvePromptFromDocumentContext =
				Boolean(requestDocumentContext) &&
				useRawPrompt &&
				overrides.prompt === undefined &&
				(documentContextInitialPrompt ?? "").trim() !== "" &&
				nextPrompt === (documentContextInitialPrompt ?? "").trim();
			if (requireConversation && !conversationId?.trim()) {
				const message = "请先从左侧新建或选择一个 session。";
				setError(message);
				notifySubmitCallback(onSubmitError, message);
				return;
			}
			if (
				(!nextPrompt && !requestDocumentContext) ||
				requestRoute.status !== "available" ||
				!requestRoute.configured
			) {
				return;
			}

			setError(null);
			setActiveSubmitCount((count) => count + 1);
			const requestKind = requestRoute.kind;
			analytics.track(AnalyticsEvent.SubmitGeneration, {
				conversation_scope_id: resolvedConversationScopeId,
				document_id: requestDocumentId,
				family_id: requestFamilyId,
				has_prompt_optimization: Boolean(overrides.promptOptimization),
				has_references:
					requestReferenceUrls.length > 0 ||
					requestReferenceAssetIds.length > 0 ||
					requestReferenceBindings.length > 0,
				kind: requestKind,
				project_id: mediaAssetProjectId,
				provider: requestRoute.provider,
				reference_count: requestReferenceCount,
				route_id: requestRoute.id,
				section_id: requestSectionId,
				task_type: requestTaskType,
				version_id: requestVersionId,
			});
			if (requestKind === "image" || requestKind === "video" || requestKind === "audio") {
				try {
					if (!overrides.selectedRoute) rememberSelectedModel?.();
				} catch {
					// Remembering a preference must not block the generation request.
				}
			}
			const requestExtraPrompt = useRawPrompt
				? ""
				: (overrides.extraPrompt ?? resolveGenerationExtraValue(extraPrompt, nextPrompt));
			const displayPrompt = generationRequestPrompt({
				extraPrompt: requestExtraPrompt,
				prompt: useRawPrompt ? promptInput : nextPrompt,
				useRawPrompt,
			});
			const softFirstFramePrompt = softFirstFrameApplication.promptBlock;
			// 软约束是写给模型看的一句话，跟提示词一起送达；用户消息里也要能看到实际发了什么。
			const promptWithSoftFirstFrame = softFirstFramePrompt
				? [displayPrompt, softFirstFramePrompt].filter(Boolean).join("\n\n")
				: displayPrompt;
			// 命中软首帧时必须显式带上提示词：走“由文档 section 兜底解析”的空提示词路径会把这段说明丢掉。
			const requestPrompt =
				shouldResolvePromptFromDocumentContext && !softFirstFramePrompt
					? ""
					: promptWithSoftFirstFrame;
			// 优化器会整段改写提示词，软首帧那句说明得作为“额外要求”一起交过去。
			const requestPromptOptimization = withSoftFirstFrameOptimization(
				overrides.promptOptimization,
				softFirstFramePrompt,
			);
			// 追加提示词不参与改写：服务端在优化结果之后原样拼上（无优化时直接拼在提示词后）。
			const requestPromptSupplements = overrides.promptSupplements?.length
				? overrides.promptSupplements
				: undefined;
			const requestProjectStyle =
				requestKind === "image" && mediaAssetProjectId
					? (overrides.projectStyle ?? { mode: "current" as const })
					: undefined;
			const localID = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
			const submittedAt = new Date();
			const submittedAtValue = submittedAt.toISOString();
			const requestReferences = requestRoute.supportsReferenceUrls
				? referenceAssetsFromInputs(requestReferenceUrls, requestReferenceAssetIds, mediaAssets)
				: [];
			const requestDetails = [
				...(overrides.requestDetails ?? []),
				...userRequestDetails(requestRoute, requestSelectedParams, requestReferences.length),
			];
			const requestParams = generationParamsWithRequestDetails(
				requestSelectedParams,
				overrides.requestDetails,
			);
			const userMessage: ChatMessage = {
				id: `${localID}:prompt`,
				role: "user",
				kind: requestKind,
				content: promptWithSoftFirstFrame,
				assets: requestReferences,
				createdAt: submittedAtValue,
				details: requestDetails,
				updatedAt: submittedAtValue,
			};
			const loadingMessage: ChatMessage = {
				id: `${localID}:assistant`,
				role: "assistant",
				kind: requestKind,
				status: requestKind === "text" ? "streaming" : "loading",
				content:
					requestKind === "image"
						? "正在生成图像..."
						: requestKind === "text"
							? ""
							: requestKind === "audio"
								? "正在生成音频..."
								: "正在提交视频任务...",
				createdAt: submittedAtValue,
				updatedAt: submittedAtValue,
			};
			setMessages((current) => [...current, userMessage, loadingMessage]);
			setActiveEntryId(loadingMessage.id);
			notifySubmitCallback(onSubmitStart, {
				kind: requestKind,
				localMessageId: loadingMessage.id,
				prompt: promptWithSoftFirstFrame,
			});
			/*
			 * 媒体生成保留提示词：分镜提示词是用户的编辑底稿，参考图也可能由
			 * 提示词里的 @ 引用派生。提交即清空会让输入区、引用条一起消失，
			 * 生成按钮也会因 canSubmit 变 false 而被禁用。
			 * 文本对话仍按聊天习惯清空输入框。
			 */
			const shouldResetPrompt = overrides.resetPrompt ?? requestKind === "text";
			if (shouldResetPrompt) setPrompt("");
			let activeAssistantMessageId = loadingMessage.id;

			try {
				await ensureGenerationConversation({
					conversationId,
					kind: requestKind,
					scopeId: resolvedConversationScopeId,
					title: conversationTitle,
				});
				if (requestKind === "text") {
					const response = await streamGenerationText(
						{
							kind: requestKind,
							conversationId: conversationId ?? undefined,
							scopeId: resolvedConversationScopeId,
							projectId: mediaAssetProjectId || undefined,
							documentId: requestDocumentId || undefined,
							sectionId: requestSectionId || undefined,
							documentContext: requestDocumentContext ?? undefined,
							capabilityId: requestTaskType,
							notificationTarget: requestNotificationTarget ?? undefined,
							routeId: requestRoute.id,
							familyId: requestFamilyId,
							versionId: requestVersionId,
							provider: requestRoute.provider,
							modelId: requestRoute.legacyModelId ?? "",
							model: requestRoute.model,
							prompt: requestPrompt,
							assetTitle: requestAssetTitle || undefined,
							params: requestParams,
							promptOptimization: requestPromptOptimization,
							promptSupplements: requestPromptSupplements,
							projectStyle: requestProjectStyle,
							referenceUrls: requestReferenceUrls,
							referenceMedia: requestReferenceMedia,
							referenceAssetIds: requestReferenceAssetIds,
							referenceBindings: requestReferenceBindings,
						},
						{
							onStart: (event) => {
								const taskId = event.taskId || activeAssistantMessageId;
								activeAssistantMessageId = taskId;
								setActiveEntryId(taskId);
								setMessages((current) =>
									current.map((message) => {
										if (message.id === userMessage.id) {
											return { ...message, id: userMessageID(taskId) };
										}
										if (message.id === loadingMessage.id) {
											return {
												...message,
												id: taskId,
												status: event.status || "streaming",
												content: event.message?.text ?? "",
											};
										}
										return message;
									}),
								);
							},
							onDelta: (delta) => {
								setMessages((current) =>
									current.map((message) =>
										message.id === activeAssistantMessageId || message.id === loadingMessage.id
											? {
													...message,
													id: activeAssistantMessageId,
													status: "streaming",
													content: `${message.content}${delta}`,
												}
											: message,
									),
								);
							},
							onDone: (message) => {
								setActiveEntryId(message.id);
								setMessages((current) =>
									current.map((currentMessage) =>
										currentMessage.id === activeAssistantMessageId ||
										currentMessage.id === loadingMessage.id
											? messageFromResponse(message, "text")
											: currentMessage.id === userMessage.id
												? { ...currentMessage, id: userMessageID(message.id) }
												: currentMessage,
									),
								);
							},
							onError: (message) => {
								setError(message);
							},
						},
					);
					notifySubmitCallback(onSubmitResponse, {
						kind: requestKind,
						localMessageId: loadingMessage.id,
						response,
					});
					void mutateTasks();
					mutateProjectGenerationTasks(requestKind);
					void mutateSWR(generationConversationsQueryKey(requestKind, resolvedConversationScopeId));
					void mutateSWR(generationConversationsQueryKey(requestKind, "", { allScopes: true }));
					notifySubmitCallback(onSubmitSuccess, requestKind);
					analytics.track(AnalyticsEvent.GenerationSubmitSuccess, {
						kind: requestKind,
						project_id: mediaAssetProjectId,
						section_id: requestSectionId,
						status: "completed",
					});
					return;
				}

				const generationPayload: GenerationMessageRequest = {
					kind: requestKind,
					conversationId: conversationId ?? undefined,
					scopeId: resolvedConversationScopeId,
					projectId: mediaAssetProjectId || undefined,
					documentId: requestDocumentId || undefined,
					sectionId: requestSectionId || undefined,
					documentContext: requestDocumentContext ?? undefined,
					capabilityId: requestTaskType,
					notificationTarget: requestNotificationTarget ?? undefined,
					routeId: requestRoute.id,
					familyId: requestFamilyId,
					versionId: requestVersionId,
					provider: requestRoute.provider,
					modelId: requestRoute.legacyModelId ?? "",
					model: requestRoute.model,
					prompt: requestPrompt,
					assetTitle: requestAssetTitle || undefined,
					params: requestParams,
					promptOptimization: requestPromptOptimization,
					promptSupplements: requestPromptSupplements,
					projectStyle: requestProjectStyle,
					sourceRefs: requestSourceRefs,
					referenceUrls: requestReferenceUrls,
					referenceMedia: requestReferenceMedia,
					referenceAssetIds: requestReferenceAssetIds,
					referenceBindings: requestReferenceBindings,
				};
				const promptOptimizedResponse = overrides.promptOptimization
					? await sendPromptOptimizedGenerationMessage(generationPayload)
					: null;
				const response =
					promptOptimizedResponse?.generation ?? (await sendGenerationMessage(generationPayload));
				const persistedUserMessage: ChatMessage = {
					...userMessage,
					id: userMessageID(response.id),
				};
				const finishedAtValue = new Date().toISOString();
				const durationMs = Math.max(0, Date.parse(finishedAtValue) - submittedAt.getTime());
				const assistantMessage = {
					...messageFromResponse(response, requestKind),
					createdAt: submittedAtValue,
					details: assistantGenerationDetails({
						createdAt: submittedAtValue,
						durationMs,
						status: response.status,
					}),
					durationMs,
					updatedAt: finishedAtValue,
				};
				setActiveEntryId(response.id);
				notifySubmitCallback(onSubmitResponse, {
					kind: requestKind,
					localMessageId: loadingMessage.id,
					response,
				});
				setMessages((current) =>
					current.map((message) => {
						if (message.id === userMessage.id) return persistedUserMessage;
						if (message.id === loadingMessage.id) return assistantMessage;
						return message;
					}),
				);
				void mutateTasks();
				mutateProjectGenerationTasks(requestKind);
				if (overrides.promptOptimization) {
					refreshPromptOptimizationTasks({
						mediaAssetProjectId,
						mutateProjectGenerationTasks,
						optimization: overrides.promptOptimization,
						scopeId: resolvedConversationScopeId,
					});
					schedulePromptOptimizedGenerationRefresh(() => {
						void mutateTasks();
						mutateProjectGenerationTasks(requestKind);
					});
				}
				void mutateSWR(generationConversationsQueryKey(requestKind, resolvedConversationScopeId));
				void mutateSWR(generationConversationsQueryKey(requestKind, "", { allScopes: true }));
				if (generatedAssetsIncludeMediaAssets(response.assets)) {
					void mutateMediaAssets();
				}
				notifySubmitCallback(onSubmitSuccess, requestKind);
				analytics.track(AnalyticsEvent.GenerationSubmitSuccess, {
					kind: requestKind,
					project_id: mediaAssetProjectId,
					response_id: response.id,
					section_id: requestSectionId,
					status: response.status,
				});
			} catch (err) {
				const message = errorMessage(err, "生成请求失败。");
				const errorMessageId = `${localID}:error`;
				const hasPersistedAssistantMessage = activeAssistantMessageId !== loadingMessage.id;
				const failedAssistantMessageId = hasPersistedAssistantMessage
					? activeAssistantMessageId
					: errorMessageId;
				const failedAtValue = new Date().toISOString();
				const durationMs = Math.max(0, Date.parse(failedAtValue) - submittedAt.getTime());
				setError(message);
				notifySubmitCallback(onSubmitError, message);
				notifySubmitCallback(onSubmitFailure, {
					kind: requestKind,
					localMessageId: loadingMessage.id,
					message,
				});
				analytics.track(AnalyticsEvent.GenerationSubmitFailure, {
					kind: requestKind,
					project_id: mediaAssetProjectId,
					section_id: requestSectionId,
				});
				if (shouldResetPrompt && (promptRef?.current ?? "").trim() === "") {
					setPrompt(promptInput);
				}
				void mutateTasks();
				mutateProjectGenerationTasks(requestKind);
				setActiveEntryId(failedAssistantMessageId);
				setMessages((current) =>
					current.map((currentMessage) =>
						currentMessage.id === loadingMessage.id ||
						currentMessage.id === activeAssistantMessageId
							? {
									id: failedAssistantMessageId,
									role: "assistant",
									kind: requestKind,
									status: "error",
									content: message,
									createdAt: submittedAtValue,
									details: assistantGenerationDetails({
										createdAt: submittedAtValue,
										durationMs,
										status: "error",
									}),
									durationMs,
									updatedAt: failedAtValue,
								}
							: currentMessage,
					),
				);
			} finally {
				setActiveSubmitCount((count) => Math.max(0, count - 1));
			}
		},
		[
			assetTitle,
			conversationId,
			conversationTitle,
			documentContext,
			documentContextInitialPrompt,
			effectiveReferenceAssetIds,
			effectiveReferenceBindings,
			effectiveReferenceUrls,
			extraPrompt,
			mediaAssetProjectId,
			mediaAssets,
			mutateMediaAssets,
			mutateProjectGenerationTasks,
			mutateTasks,
			notificationTarget,
			onSubmitError,
			onSubmitFailure,
			onSubmitResponse,
			onSubmitStart,
			onSubmitSuccess,
			rememberSelectedModel,
			prompt,
			promptRef,
			requireConversation,
			resolvedConversationScopeId,
			sectionId,
			softFirstFrame,
			taskType,
			selectedFamily.id,
			selectedParams,
			selectedRoute,
			selectedVersion.id,
			sourceRefs,
			setActiveEntryId,
			setError,
			setMessages,
			setPrompt,
			useRawPrompt,
		],
	);

	const submit = useCallback(
		async (event: React.FormEvent<HTMLFormElement>) => {
			event.preventDefault();
			await submitGeneration();
		},
		[submitGeneration],
	);

	return {
		isSubmitting,
		submit,
		submitGeneration,
	};
};

const ensureGenerationConversation = async ({
	conversationId,
	kind,
	scopeId,
	title,
}: {
	conversationId?: string | null;
	kind: GenerationKind;
	scopeId?: string | null;
	title?: string | null;
}) => {
	const id = conversationId?.trim();
	const conversationTitle = title?.trim();
	if (!id || !scopeId?.trim() || !conversationTitle) return;

	await createGenerationConversation({
		id,
		kind,
		scopeId: scopeId.trim(),
		title: conversationTitle,
	});
};
