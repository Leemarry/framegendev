import { act, renderHook } from "@testing-library/react";
import type React from "react";
import { useState } from "react";
import type { KeyedMutator } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MediaAssetsResponse } from "@/domains/workspace/api/media";
import type {
	GenerationFamily,
	GenerationMessageResponse,
	GenerationRoute,
	GenerationTasksResponse,
	GenerationVersion,
} from "@/domains/generation/api/generation";
import {
	createGenerationConversation,
	sendPromptOptimizedGenerationMessage,
	sendGenerationMessage,
	streamGenerationText,
} from "@/domains/generation/api/generation";
import type { ChatMessage, GenerationExtraValue } from "./useGenerationWorkspace.helpers";
import {
	type GenerationSubmitFailureEvent,
	type GenerationSubmitResponseEvent,
	type GenerationSubmitStartEvent,
	generationRequestPrompt,
	useGenerationSubmit,
} from "./useGenerationSubmit";

vi.mock("@/domains/generation/api/generation", () => ({
	createGenerationConversation: vi.fn(),
	generationConversationsQueryKey: (
		kind?: string,
		scopeId = "studio",
		options: { allScopes?: boolean } = {},
	): readonly [string, string, string] => [
		"/generation/conversations",
		options.allScopes ? "*" : scopeId,
		kind ?? "",
	],
	generationTasksQueryKey: (
		sessionId?: string | null,
		kind?: string,
		scopeId = "studio",
		projectId?: string | null,
	): readonly [string, string, string, string, string] => [
		"/generation/tasks",
		scopeId,
		sessionId?.trim() || "",
		kind ?? "",
		projectId?.trim() || "",
	],
	sendPromptOptimizedGenerationMessage: vi.fn(),
	sendGenerationMessage: vi.fn(),
	streamGenerationText: vi.fn(),
}));

const imageFamily: GenerationFamily = {
	id: "family-image",
	label: "Image Family",
	kind: "image",
};

const imageVersion: GenerationVersion = {
	id: "version-image",
	familyId: imageFamily.id,
	label: "Image v1",
	kind: "image",
	canonicalModel: "image-model",
	capabilities: {
		async: false,
		supportsReferenceUrls: true,
	},
};

const imageRoute: GenerationRoute = {
	id: "route-image",
	familyId: imageFamily.id,
	versionId: imageVersion.id,
	label: "Image Route",
	kind: "image",
	provider: "openai",
	model: "image-model",
	adapter: "test.image",
	docUrl: "",
	async: false,
	supportsReferenceUrls: true,
	status: "available",
	configured: true,
	params: [],
};

const libTVImageFamily: GenerationFamily = {
	id: "gpt-image",
	label: "GPT Image",
	kind: "image",
};

const libTVImageVersion: GenerationVersion = {
	id: "gpt-image-2",
	familyId: libTVImageFamily.id,
	label: "GPT Image 2",
	kind: "image",
	canonicalModel: "gpt-image-2",
	capabilities: {
		async: false,
		supportsReferenceUrls: true,
	},
};

const libTVImageRoute: GenerationRoute = {
	id: "libtv.gpt-image-2",
	familyId: libTVImageFamily.id,
	versionId: libTVImageVersion.id,
	label: "LibTV",
	kind: "image",
	provider: "libtv",
	model: "Lib Image",
	adapter: "libtv.cli.image",
	docUrl: "https://www.liblib.tv/cli",
	async: false,
	supportsReferenceUrls: true,
	maxReferenceUrls: 10,
	status: "available",
	configured: true,
	params: [],
};

const videoFamily: GenerationFamily = {
	id: "family-video",
	label: "Video Family",
	kind: "video",
};

const videoVersion: GenerationVersion = {
	id: "version-video",
	familyId: videoFamily.id,
	label: "Video v1",
	kind: "video",
	canonicalModel: "video-model",
	capabilities: {
		async: true,
		supportsReferenceUrls: true,
	},
};

const videoRoute: GenerationRoute = {
	id: "route-video",
	familyId: videoFamily.id,
	versionId: videoVersion.id,
	label: "Video Route",
	kind: "video",
	provider: "dmx",
	model: "video-model",
	adapter: "test.video",
	docUrl: "",
	async: true,
	supportsReferenceUrls: true,
	status: "available",
	configured: true,
	params: [],
};

const textFamily: GenerationFamily = {
	id: "family-text",
	label: "Text Family",
	kind: "text",
};

const textVersion: GenerationVersion = {
	id: "version-text",
	familyId: textFamily.id,
	label: "Text v1",
	kind: "text",
	canonicalModel: "text-model",
	capabilities: {
		async: false,
		supportsReferenceUrls: false,
	},
};

const textRoute: GenerationRoute = {
	id: "route-text",
	familyId: textFamily.id,
	versionId: textVersion.id,
	label: "Text Route",
	kind: "text",
	provider: "dmx",
	model: "text-model",
	adapter: "test.text",
	docUrl: "",
	async: false,
	supportsReferenceUrls: false,
	status: "available",
	configured: true,
	params: [],
};

const generationResponse = (overrides: Partial<GenerationMessageResponse> = {}) => ({
	id: "task-1",
	role: "assistant",
	status: "completed",
	message: "done",
	assets: [],
	usage: {
		inputTokens: 1,
		outputTokens: 1,
		totalTokens: 2,
		reasoningTokens: 0,
		cachedTokens: 0,
	},
	...overrides,
});

const renderSubmitHook = (
	options: {
		onSubmitError?: (message: string) => void;
		onSubmitFailure?: (event: GenerationSubmitFailureEvent) => void;
		onSubmitResponse?: (event: GenerationSubmitResponseEvent) => void;
		onSubmitStart?: (event: GenerationSubmitStartEvent) => void;
		onSubmitSuccess?: (kind: GenerationSubmitStartEvent["kind"]) => void;
		rememberSelectedModel?: () => void;
		conversationTitle?: string | null;
		documentContext?: Parameters<typeof useGenerationSubmit>[0]["documentContext"];
		documentContextInitialPrompt?: string;
		extraPrompt?: GenerationExtraValue<string>;
		prompt?: string;
		promptRef?: React.MutableRefObject<string>;
		selectedFamily?: GenerationFamily;
		selectedParams?: Record<string, unknown>;
		selectedRoute?: GenerationRoute;
		selectedVersion?: GenerationVersion;
		useRawPrompt?: boolean;
		assetTitle?: string;
		softFirstFrame?: Parameters<typeof useGenerationSubmit>[0]["softFirstFrame"];
	} = {},
) => {
	const mutateMediaAssets = vi.fn(async () => ({
		assets: [],
	})) as unknown as KeyedMutator<MediaAssetsResponse>;
	const mutateProjectGenerationTasks = vi.fn();
	const mutateTasks = vi.fn(async () => ({
		tasks: [],
	})) as unknown as KeyedMutator<GenerationTasksResponse>;

	const result = renderHook(() => {
		const [activeEntryId, setActiveEntryId] = useState<string | null>(null);
		const [error, setError] = useState<string | null>(null);
		const [messages, setMessages] = useState<ChatMessage[]>([]);
		const [prompt, setPrompt] = useState(options.prompt ?? "draw a cat");

		return {
			activeEntryId,
			error,
			messages,
			prompt,
			...useGenerationSubmit({
				assetTitle: options.assetTitle,
				conversationId: "session-1",
				conversationTitle: options.conversationTitle,
				documentContext: options.documentContext,
				documentContextInitialPrompt: options.documentContextInitialPrompt,
				effectiveReferenceAssetIds: ["asset-1"],
				effectiveReferenceBindings: [
					{
						assetId: "asset-1",
						blockId: "section_ref",
						documentId: "doc-ref",
						kind: "section",
					},
				],
				effectiveReferenceUrls: ["https://example.test/reference.png"],
				extraPrompt: options.extraPrompt ?? "",
				mediaAssetProjectId: "project-1",
				mediaAssets: [
					{
						id: "asset-1",
						kind: "image",
						filename: "reference.png",
						mimeType: "image/png",
						sizeBytes: 100,
						url: "/media/reference.png",
						projectId: "project-1",
						createdAt: "2026-06-04T00:00:00.000Z",
						updatedAt: "2026-06-04T00:00:00.000Z",
					},
					{
						id: "asset-2",
						kind: "image",
						filename: "end.png",
						mimeType: "image/png",
						sizeBytes: 100,
						url: "/media/asset-2.png",
						projectId: "project-1",
						createdAt: "2026-06-04T00:00:00.000Z",
						updatedAt: "2026-06-04T00:00:00.000Z",
					},
				],
				mutateMediaAssets,
				mutateProjectGenerationTasks,
				mutateTasks,
				onSubmitError: options.onSubmitError,
				onSubmitFailure: options.onSubmitFailure,
				onSubmitResponse: options.onSubmitResponse,
				onSubmitStart: options.onSubmitStart,
				onSubmitSuccess: options.onSubmitSuccess,
				rememberSelectedModel: options.rememberSelectedModel,
				prompt,
				promptRef: options.promptRef,
				resolvedConversationScopeId: "scope-1",
				selectedFamily: options.selectedFamily ?? imageFamily,
				selectedParams: options.selectedParams ?? {
					size: "1024x1024",
				},
				selectedRoute: options.selectedRoute ?? imageRoute,
				selectedVersion: options.selectedVersion ?? imageVersion,
				setActiveEntryId,
				setError,
				setMessages,
				setPrompt,
				softFirstFrame: options.softFirstFrame,
				useRawPrompt: options.useRawPrompt,
			}),
		};
	});

	return {
		...result,
		mutateMediaAssets,
		mutateProjectGenerationTasks,
		mutateTasks,
	};
};

describe("typed generation references", () => {
	it("sends unverified video references once instead of dropping them", async () => {
		vi.mocked(sendGenerationMessage).mockResolvedValue(generationResponse());
		const { result } = renderSubmitHook({
			selectedRoute: {
				...videoRoute,
				provider: "custom-relay",
				referenceCapability: "unknown",
			},
			selectedFamily: videoFamily,
			selectedVersion: videoVersion,
		});
		await act(async () => {
			await result.current.submitGeneration({
				referenceMedia: [
					{ kind: "image", role: "firstFrame", referenceName: "人物", url: "/person.png" },
				],
			});
		});
		expect(sendGenerationMessage).toHaveBeenCalledTimes(1);
		expect(vi.mocked(sendGenerationMessage).mock.lastCall?.[0]).toMatchObject({
			referenceMedia: expect.arrayContaining([
				{ kind: "image", role: "firstFrame", referenceName: "人物", url: "/person.png" },
			]),
		});
	});
	it("preserves image references on the streaming text request", async () => {
		vi.mocked(streamGenerationText).mockResolvedValue(generationResponse());
		const { result } = renderSubmitHook({
			selectedRoute: { ...textRoute, supportsReferenceUrls: true },
			selectedFamily: textFamily,
			selectedVersion: textVersion,
		});
		await act(async () => {
			await result.current.submitGeneration();
		});
		expect(vi.mocked(streamGenerationText).mock.lastCall?.[0]).toMatchObject({
			referenceUrls: ["https://example.test/reference.png"],
			referenceAssetIds: ["asset-1"],
			referenceMedia: [
				{ kind: "image", role: "reference", url: "https://example.test/reference.png" },
				{ kind: "image", role: "reference", url: "/media/reference.png", mimeType: "image/png" },
			],
		});
	});
	it("retains typed video/audio roles alongside legacy reference fields", async () => {
		vi.mocked(sendGenerationMessage).mockResolvedValue({
			id: "typed-result",
			role: "assistant",
			status: "completed",
			message: "",
			assets: [],
			usage: {
				inputTokens: 0,
				outputTokens: 0,
				totalTokens: 0,
				reasoningTokens: 0,
				cachedTokens: 0,
			},
		});
		const { result } = renderSubmitHook({
			selectedRoute: videoRoute,
			selectedFamily: videoFamily,
			selectedVersion: videoVersion,
		});
		await act(async () => {
			await result.current.submitGeneration({
				referenceUrls: ["/clip.mp4", "/voice.mp3"],
				referenceAssetIds: [],
				referenceMedia: [
					{ kind: "video", role: "reference", url: "/clip.mp4" },
					{ kind: "audio", role: "reference", url: "/voice.mp3" },
				],
			});
		});
		expect(vi.mocked(sendGenerationMessage).mock.lastCall?.[0]).toMatchObject({
			referenceUrls: ["/clip.mp4", "/voice.mp3"],
			referenceMedia: [
				{ kind: "video", role: "reference", url: "/clip.mp4" },
				{ kind: "audio", role: "reference", url: "/voice.mp3" },
			],
		});
	});

	it("软首帧只重排参考图并补一段提示词，不改角色也不多传字段", async () => {
		vi.mocked(sendGenerationMessage).mockResolvedValue(generationResponse());
		const { result } = renderSubmitHook({
			selectedRoute: videoRoute,
			selectedFamily: videoFamily,
			selectedVersion: videoVersion,
			softFirstFrame: { ref: "asset-2", fromShot: "镜01 4s | 檐雨·上弦" },
		});

		await act(async () => {
			await result.current.submitGeneration({
				referenceAssetIds: ["asset-1", "asset-2"],
				referenceUrls: [],
			});
		});

		const request = vi.mocked(sendGenerationMessage).mock.lastCall?.[0];
		expect(request?.referenceAssetIds).toEqual(["asset-2", "asset-1"]);
		expect(request?.referenceMedia?.map(({ url }) => url)).toEqual([
			"/media/asset-2.png",
			"/media/reference.png",
		]);
		// 软约束：角色始终是普通参考，首尾帧字段一个都不出现。
		expect(request?.referenceMedia?.every(({ role }) => role !== "firstFrame")).toBe(true);
		expect(request?.prompt).toContain("上一镜「镜01 4s | 檐雨·上弦」的最后一帧");
		expect(request?.prompt).toContain("draw a cat");
	});

	it("标记里存的是同源绝对地址时，仍然把那张排到参考图第一位", async () => {
		vi.mocked(sendGenerationMessage).mockResolvedValue(generationResponse());
		const { result } = renderSubmitHook({
			selectedRoute: videoRoute,
			selectedFamily: videoFamily,
			selectedVersion: videoVersion,
			// 参考条存的是 referenceUrlFromGenerationSource 归一后的绝对地址。
			softFirstFrame: {
				ref: "asset-2",
				url: "http://localhost:5273/media/asset-2.png",
				fromShot: "镜01 4s | 檐雨·上弦",
			},
		});

		await act(async () => {
			await result.current.submitGeneration({
				referenceAssetIds: ["asset-1", "asset-2"],
				referenceUrls: [],
			});
		});

		const request = vi.mocked(sendGenerationMessage).mock.lastCall?.[0];
		expect(request?.referenceMedia?.map(({ url }) => url)).toEqual([
			"/media/asset-2.png",
			"/media/reference.png",
		]);
		expect(request?.prompt).toContain("第 1 张参考图");
	});

	it("优化并生成时把软首帧说明作为额外要求，避免被整段改写掉", async () => {
		vi.mocked(sendPromptOptimizedGenerationMessage).mockResolvedValue({
			generation: generationResponse(),
			optimization: generationResponse(),
		});
		const { result } = renderSubmitHook({
			selectedRoute: videoRoute,
			selectedFamily: videoFamily,
			selectedVersion: videoVersion,
			softFirstFrame: { ref: "asset-2", fromShot: "镜01 4s | 檐雨·上弦" },
		});

		await act(async () => {
			await result.current.submitGeneration({
				referenceAssetIds: ["asset-1", "asset-2"],
				referenceUrls: [],
				promptOptimization: {
					capabilityId: "studio",
					executor: "route",
					referencePrompt: "",
				},
			});
		});

		const request = vi.mocked(sendPromptOptimizedGenerationMessage).mock.lastCall?.[0];
		expect(request?.promptOptimization?.instructions).toContain("第 1 张参考图");
		expect(request?.prompt).toContain("上一镜「镜01 4s | 檐雨·上弦」的最后一帧");
	});
});

describe("useGenerationSubmit", () => {
	afterEach(() => {
		vi.clearAllMocks();
	});

	it("builds the request prompt with explicit extra context only", () => {
		const prompt = generationRequestPrompt({
			extraPrompt: "引用资料：角色设定",
			prompt: "生成角色设定图",
		});

		expect(prompt).toContain("生成角色设定图");
		expect(prompt).toContain("引用资料：角色设定");
		expect(prompt).not.toContain("项目视觉风格：");
		expect(prompt).not.toContain("本次图片/视频生成必须遵循这个风格。");
	});

	it("can bypass prompt enrichment and keep the prompt unchanged", () => {
		const prompt = generationRequestPrompt({
			extraPrompt: "引用资料：角色设定",
			prompt: "  生成角色设定图\n",
			useRawPrompt: true,
		});

		expect(prompt).toBe("  生成角色设定图\n");
	});

	it("submits image generations and replaces optimistic messages with the response", async () => {
		const response = generationResponse({
			assets: [
				{
					kind: "image",
					url: "http://127.0.0.1:48273/api/v1/media-assets/generated/content",
				},
			],
		});
		vi.mocked(sendGenerationMessage).mockResolvedValue(response);
		const onSubmitStart = vi.fn();
		const onSubmitResponse = vi.fn();
		const onSubmitSuccess = vi.fn();
		const rememberSelectedModel = vi.fn();
		const { mutateMediaAssets, mutateProjectGenerationTasks, mutateTasks, result } =
			renderSubmitHook({
				onSubmitResponse,
				onSubmitStart,
				onSubmitSuccess,
				rememberSelectedModel,
			});

		await act(async () => {
			await result.current.submitGeneration();
		});

		expect(sendGenerationMessage).toHaveBeenCalledWith(
			expect.objectContaining({
				conversationId: "session-1",
				familyId: imageFamily.id,
				kind: "image",
				model: "image-model",
				params: { size: "1024x1024" },
				projectId: "project-1",
				prompt: "draw a cat",
				referenceAssetIds: ["asset-1"],
				referenceUrls: ["https://example.test/reference.png"],
				routeId: imageRoute.id,
				scopeId: "scope-1",
				versionId: imageVersion.id,
			}),
		);
		// 媒体生成保留提示词，避免提交后输入区和 @ 引用一起消失。
		expect(result.current.prompt).toBe("draw a cat");
		expect(result.current.error).toBeNull();
		expect(result.current.activeEntryId).toBe(response.id);
		expect(result.current.messages).toEqual([
			expect.objectContaining({
				id: "task-1:prompt",
				role: "user",
				content: "draw a cat",
				assets: [
					{ kind: "image", url: "https://example.test/reference.png" },
					{ kind: "image", url: "/media/reference.png", mimeType: "image/png" },
				],
			}),
			expect.objectContaining({
				id: "task-1",
				role: "assistant",
				status: "completed",
				content: "done",
				assets: response.assets,
				details: expect.arrayContaining([
					expect.objectContaining({ label: "生成耗时" }),
					expect.objectContaining({ label: "生成时间" }),
				]),
			}),
		]);
		expect(onSubmitStart).toHaveBeenCalledWith(
			expect.objectContaining({ kind: "image", prompt: "draw a cat" }),
		);
		expect(onSubmitResponse).toHaveBeenCalledWith(
			expect.objectContaining({ kind: "image", response }),
		);
		expect(onSubmitSuccess).toHaveBeenCalledWith("image");
		expect(rememberSelectedModel).toHaveBeenCalledTimes(1);
		expect(mutateTasks).toHaveBeenCalledTimes(1);
		expect(mutateProjectGenerationTasks).toHaveBeenCalledWith("image");
		expect(mutateMediaAssets).toHaveBeenCalledTimes(1);
	});

	it("submits LibTV image route metadata, canonical params, and image references", async () => {
		vi.mocked(sendGenerationMessage).mockResolvedValue(generationResponse());
		const { result } = renderSubmitHook({
			selectedFamily: libTVImageFamily,
			selectedParams: {
				aspectRatio: "9:16",
				quality: "high",
				resolution: "4K",
			},
			selectedRoute: libTVImageRoute,
			selectedVersion: libTVImageVersion,
		});

		await act(async () => {
			await result.current.submitGeneration();
		});

		expect(sendGenerationMessage).toHaveBeenCalledWith(
			expect.objectContaining({
				familyId: "gpt-image",
				kind: "image",
				model: "Lib Image",
				params: {
					aspectRatio: "9:16",
					quality: "high",
					resolution: "4K",
				},
				provider: "libtv",
				referenceAssetIds: ["asset-1"],
				referenceUrls: ["https://example.test/reference.png"],
				routeId: "libtv.gpt-image-2",
				versionId: "gpt-image-2",
			}),
		);
	});

	it("does not count reference bindings against the selected route limit", async () => {
		vi.mocked(sendGenerationMessage).mockResolvedValue(generationResponse());
		const onSubmitFailure = vi.fn();
		const { result } = renderSubmitHook({
			onSubmitFailure,
			selectedRoute: { ...imageRoute, maxReferenceUrls: 2 },
		});

		await act(async () => {
			await result.current.submitGeneration();
		});

		expect(sendGenerationMessage).toHaveBeenCalledWith(
			expect.objectContaining({
				referenceAssetIds: ["asset-1"],
				referenceBindings: [
					{
						assetId: "asset-1",
						blockId: "section_ref",
						documentId: "doc-ref",
						kind: "section",
					},
				],
				referenceUrls: ["https://example.test/reference.png"],
			}),
		);
		expect(onSubmitFailure).not.toHaveBeenCalled();
		expect(result.current.error).toBeNull();
	});

	it("blocks generation when provider references exceed the selected route limit", async () => {
		const onSubmitFailure = vi.fn();
		const { result } = renderSubmitHook({
			onSubmitFailure,
			selectedRoute: { ...imageRoute, maxReferenceUrls: 1 },
		});

		await act(async () => {
			await result.current.submitGeneration();
		});

		expect(sendGenerationMessage).not.toHaveBeenCalled();
		expect(result.current.error).toBe("当前模型最多支持 1 个参考素材。");
		expect(onSubmitFailure).toHaveBeenCalledWith({
			kind: "image",
			localMessageId: "",
			message: "当前模型最多支持 1 个参考素材。",
		});
		expect(result.current.messages).toEqual([]);
	});

	it("schedules follow-up task refreshes for server-side prompt optimization", async () => {
		vi.useFakeTimers();
		try {
			vi.mocked(sendPromptOptimizedGenerationMessage).mockResolvedValue({
				generation: generationResponse({ status: "submitted" }),
				optimization: generationResponse({
					id: "task-text",
					status: "completed",
					text: "optimized prompt",
				}),
				optimizedPrompt: "optimized prompt",
			});
			const { mutateProjectGenerationTasks, mutateTasks, result } = renderSubmitHook();

			await act(async () => {
				await result.current.submitGeneration({
					promptOptimization: {
						model: "text-model",
						referenceName: "电影质感",
						referencePrompt: "cinematic lighting, detailed composition",
						routeId: "text-route",
					},
				});
			});

			expect(sendPromptOptimizedGenerationMessage).toHaveBeenCalledWith(
				expect.objectContaining({
					kind: "image",
					promptOptimization: expect.objectContaining({
						routeId: "text-route",
					}),
				}),
			);
			expect(sendGenerationMessage).not.toHaveBeenCalled();
			expect(mutateTasks).toHaveBeenCalledTimes(1);
			expect(mutateProjectGenerationTasks).toHaveBeenCalledTimes(2);
			expect(mutateProjectGenerationTasks).toHaveBeenNthCalledWith(1, "image");
			expect(mutateProjectGenerationTasks).toHaveBeenNthCalledWith(2, "text");

			await act(async () => {
				await vi.advanceTimersByTimeAsync(1_000);
			});
			expect(mutateTasks).toHaveBeenCalledTimes(2);
			expect(mutateProjectGenerationTasks).toHaveBeenCalledTimes(3);
			expect(mutateProjectGenerationTasks).toHaveBeenLastCalledWith("image");

			await act(async () => {
				await vi.advanceTimersByTimeAsync(2_000);
			});
			expect(mutateTasks).toHaveBeenCalledTimes(3);
			expect(mutateProjectGenerationTasks).toHaveBeenCalledTimes(4);

			await act(async () => {
				await vi.advanceTimersByTimeAsync(5_000);
			});
			expect(mutateTasks).toHaveBeenCalledTimes(4);
			expect(mutateProjectGenerationTasks).toHaveBeenCalledTimes(5);
		} finally {
			vi.useRealTimers();
		}
	});

	it("passes the asset title through generation requests", async () => {
		vi.mocked(sendGenerationMessage).mockResolvedValue(generationResponse());
		const { result } = renderSubmitHook({
			assetTitle: "主角登场",
		});

		await act(async () => {
			await result.current.submitGeneration();
		});

		expect(sendGenerationMessage).toHaveBeenCalledWith(
			expect.objectContaining({
				assetTitle: "主角登场",
			}),
		);
	});

	it("submits the raw prompt without resolving extra prompt or style layers", async () => {
		vi.mocked(sendGenerationMessage).mockResolvedValue(generationResponse());
		const extraPrompt = vi.fn(() => "引用资料：不应附加");
		const { result } = renderSubmitHook({
			extraPrompt,
			prompt: "  draw a cat\nwith props  ",
			useRawPrompt: true,
		});

		await act(async () => {
			await result.current.submitGeneration();
		});

		expect(extraPrompt).not.toHaveBeenCalled();
		expect(sendGenerationMessage).toHaveBeenCalledWith(
			expect.objectContaining({
				prompt: "  draw a cat\nwith props  ",
			}),
		);
		expect(result.current.messages).toEqual([
			expect.objectContaining({
				id: "task-1:prompt",
				content: "  draw a cat\nwith props  ",
			}),
			expect.objectContaining({
				id: "task-1",
			}),
		]);
	});

	it("lets the server resolve an unchanged document-context prompt from the database", async () => {
		vi.mocked(sendGenerationMessage).mockResolvedValue(generationResponse());
		const onSubmitStart = vi.fn();
		const { result } = renderSubmitHook({
			documentContext: {
				projectId: "project-1",
				documentId: "doc-a",
				sectionId: "section_a",
			},
			documentContextInitialPrompt: "数据库 section 文案",
			onSubmitStart,
			prompt: "数据库 section 文案",
			useRawPrompt: true,
		});

		await act(async () => {
			await result.current.submitGeneration();
		});

		expect(sendGenerationMessage).toHaveBeenCalledWith(
			expect.objectContaining({
				documentId: "doc-a",
				documentContext: {
					projectId: "project-1",
					documentId: "doc-a",
					sectionId: "section_a",
				},
				prompt: "",
			}),
		);
		expect(result.current.messages[0]).toEqual(
			expect.objectContaining({
				content: "数据库 section 文案",
			}),
		);
		expect(onSubmitStart).toHaveBeenCalledWith(
			expect.objectContaining({ prompt: "数据库 section 文案" }),
		);
	});

	it("submits an edited document-context prompt instead of deferring to the database", async () => {
		vi.mocked(sendGenerationMessage).mockResolvedValue(generationResponse());
		const { result } = renderSubmitHook({
			documentContext: {
				projectId: "project-1",
				documentId: "doc-a",
				sectionId: "section_a",
			},
			documentContextInitialPrompt: "数据库 section 文案",
			prompt: "用户改过的提示词",
			useRawPrompt: true,
		});

		await act(async () => {
			await result.current.submitGeneration();
		});

		expect(sendGenerationMessage).toHaveBeenCalledWith(
			expect.objectContaining({
				documentId: "doc-a",
				prompt: "用户改过的提示词",
			}),
		);
	});

	it("uses the latest prompt ref when the rendered prompt state is stale", async () => {
		vi.mocked(sendGenerationMessage).mockResolvedValue(generationResponse());
		const promptRef = { current: "fresh prompt from editor blur" };
		const { result } = renderSubmitHook({
			prompt: "stale rendered prompt",
			promptRef,
		});

		await act(async () => {
			await result.current.submitGeneration();
		});

		expect(sendGenerationMessage).toHaveBeenCalledWith(
			expect.objectContaining({
				prompt: "fresh prompt from editor blur",
			}),
		);
		expect(result.current.messages).toEqual([
			expect.objectContaining({
				id: "task-1:prompt",
				content: "fresh prompt from editor blur",
			}),
			expect.objectContaining({
				id: "task-1",
			}),
		]);
	});

	it("ensures a named conversation before submitting", async () => {
		vi.mocked(sendGenerationMessage).mockResolvedValue(generationResponse());
		const { result } = renderSubmitHook({
			conversationTitle: "Project Alpha",
		});

		await act(async () => {
			await result.current.submitGeneration();
		});

		expect(createGenerationConversation).toHaveBeenCalledWith({
			id: "session-1",
			kind: "image",
			scopeId: "scope-1",
			title: "Project Alpha",
		});
	});

	it("remembers video model selections when submitting video generations", async () => {
		vi.mocked(sendGenerationMessage).mockResolvedValue(generationResponse());
		const rememberSelectedModel = vi.fn();
		const { result } = renderSubmitHook({
			prompt: "make a clip",
			rememberSelectedModel,
			selectedFamily: videoFamily,
			selectedRoute: videoRoute,
			selectedVersion: videoVersion,
		});

		await act(async () => {
			await result.current.submitGeneration();
		});

		expect(sendGenerationMessage).toHaveBeenCalledWith(
			expect.objectContaining({
				kind: "video",
				model: "video-model",
				routeId: videoRoute.id,
				versionId: videoVersion.id,
			}),
		);
		expect(rememberSelectedModel).toHaveBeenCalledTimes(1);
		expect(result.current.prompt).toBe("make a clip");
	});

	it("turns failed requests into error messages and failure callbacks", async () => {
		vi.mocked(sendGenerationMessage).mockRejectedValue(new Error("network down"));
		const onSubmitError = vi.fn();
		const onSubmitFailure = vi.fn();
		const onSubmitSuccess = vi.fn();
		const { mutateMediaAssets, mutateProjectGenerationTasks, mutateTasks, result } =
			renderSubmitHook({
				onSubmitError,
				onSubmitFailure,
				onSubmitSuccess,
				prompt: "draw failure",
			});

		await act(async () => {
			await result.current.submitGeneration();
		});

		expect(result.current.prompt).toBe("draw failure");
		expect(result.current.error).toBe("network down");
		expect(result.current.messages).toEqual([
			expect.objectContaining({
				role: "user",
				content: "draw failure",
			}),
			expect.objectContaining({
				role: "assistant",
				status: "error",
				content: "network down",
				details: expect.arrayContaining([
					expect.objectContaining({ label: "生成耗时" }),
					expect.objectContaining({ label: "生成时间" }),
				]),
			}),
		]);
		expect(result.current.activeEntryId).toContain(":error");
		expect(onSubmitError).toHaveBeenCalledWith("network down");
		expect(onSubmitFailure).toHaveBeenCalledWith(
			expect.objectContaining({ kind: "image", message: "network down" }),
		);
		expect(onSubmitSuccess).not.toHaveBeenCalled();
		expect(mutateTasks).toHaveBeenCalledTimes(1);
		expect(mutateProjectGenerationTasks).toHaveBeenCalledWith("image");
		expect(mutateMediaAssets).not.toHaveBeenCalled();
	});

	it("preserves server error messages from plain ApiError objects", async () => {
		const serverMessage =
			"@ doc-file/section-character has text but no selected reference image; generate/select its image before submitting media";
		vi.mocked(sendGenerationMessage).mockRejectedValue({
			code: 400,
			message: serverMessage,
		});
		const onSubmitFailure = vi.fn();
		const { result } = renderSubmitHook({
			onSubmitFailure,
			prompt: "draw failure",
		});

		await act(async () => {
			await result.current.submitGeneration();
		});

		expect(result.current.error).toBe(serverMessage);
		expect(result.current.messages).toEqual([
			expect.objectContaining({
				role: "user",
				content: "draw failure",
			}),
			expect.objectContaining({
				role: "assistant",
				status: "error",
				content: serverMessage,
			}),
		]);
		expect(onSubmitFailure).toHaveBeenCalledWith(
			expect.objectContaining({ kind: "image", message: serverMessage }),
		);
	});

	it("keeps the task id when a streamed text request fails after start", async () => {
		vi.mocked(streamGenerationText).mockImplementation(async (_request, handlers) => {
			handlers?.onStart?.({
				type: "start",
				taskId: "task-text",
				conversationId: "session-1",
				status: "running",
				message: generationResponse({
					id: "task-text",
					status: "running",
					message: "文本生成中...",
				}),
			});
			handlers?.onError?.("provider failed", {
				type: "error",
				taskId: "task-text",
				status: "failed",
				error: "provider failed",
			});
			throw new Error("provider failed");
		});
		const rememberSelectedModel = vi.fn();
		const { mutateProjectGenerationTasks, mutateTasks, result } = renderSubmitHook({
			rememberSelectedModel,
			prompt: "write text",
			selectedFamily: textFamily,
			selectedRoute: {
				...textRoute,
				supportsReferenceUrls: true,
				referenceCapability: "supported",
			},
			selectedVersion: textVersion,
		});

		await act(async () => {
			await result.current.submitGeneration();
		});

		expect(streamGenerationText).toHaveBeenCalledWith(
			expect.objectContaining({
				kind: "text",
				prompt: "write text",
				routeId: textRoute.id,
			}),
			expect.any(Object),
		);
		expect(result.current.error).toBe("provider failed");
		expect(result.current.activeEntryId).toBe("task-text");
		expect(result.current.messages).toEqual([
			expect.objectContaining({
				id: "task-text:prompt",
				role: "user",
				content: "write text",
			}),
			expect.objectContaining({
				id: "task-text",
				role: "assistant",
				status: "error",
				content: "provider failed",
			}),
		]);
		expect(mutateTasks).toHaveBeenCalledTimes(1);
		expect(mutateProjectGenerationTasks).toHaveBeenCalledWith("text");
		expect(rememberSelectedModel).not.toHaveBeenCalled();
	});
});
