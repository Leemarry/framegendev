import { useMemo, useRef } from "react";
import useSWR from "swr";
import {
	type GenerationKind,
	type GenerationMessageRequest,
	getGenerationModels,
	generationModelsKey,
} from "@/domains/generation/api/generation";
import type { PromptOptimizeDelegate } from "@/domains/generation/components/MediaGenerationWorkspace";
import { usePromptOptimizeSetup } from "@/domains/generation/hooks/usePromptOptimizeSetup";
import { usePromptOptimizeTasks } from "@/domains/generation/hooks/usePromptOptimizeTasks";
import { appendPromptOptimizeText } from "@/domains/generation/lib/prompt-optimize-runner";
import { getProjects, projectsKey } from "@/domains/projects/api/projects";

export interface PromptOptimizeDelegateTarget {
	/** 该角色的文档类别决定的 capability，缺省回落到 studio。 */
	capabilityId?: string;
	documentContext?: GenerationMessageRequest["documentContext"];
	key: string;
	title: string;
}

export interface UsePromptOptimizeDelegateOptions {
	kind: GenerationKind;
	/** 结果写回该角色自己的提示词草稿：切走再切回来仍然能看到。 */
	onResult?: (key: string, prompt: string) => void;
	projectId?: string;
	targets: PromptOptimizeDelegateTarget[];
}

const withKindPrefix = (kind: GenerationKind, key: string) => `${kind}:${key}`;

const stripKindPrefix = (kind: GenerationKind, key: string) =>
	key.startsWith(`${kind}:`) ? key.slice(kind.length + 1) : key;

/**
 * 单条提示词优化的执行外壳。
 *
 * 为什么放在弹窗层而不是角色面板里：面板会随角色切换卸载，任务若挂在面板上，
 * 组件一卸载 AbortController 就会把请求掐掉——用户只是切到下一个角色，从没要求取消。
 *
 * 任务本体在模块级中心里跑，这里只负责提供模型/技能包/会话，并把状态映射出来。
 * 所以切换角色、关掉弹窗，正在跑的那一条都会继续，结果照旧写回它自己的草稿。
 */
export const usePromptOptimizeDelegate = ({
	kind,
	onResult,
	projectId,
	targets,
}: UsePromptOptimizeDelegateOptions) => {
	const { data: modelCatalog } = useSWR(generationModelsKey, getGenerationModels);
	const { data: projectsData } = useSWR(projectId ? projectsKey : null, getProjects);
	const projectName =
		projectsData?.projects.find((project) => project.id === projectId)?.name ?? "";
	// 模型、会话、系统提示词与单角色面板走同一套准备逻辑，避免两个入口结果不一致。
	const setup = usePromptOptimizeSetup({
		catalog: modelCatalog,
		conversationId: null,
		conversationScopeId: null,
		conversationTitle: null,
		kind,
		projectId,
		projectName,
	});

	const { cancel, isRunning, start, tasks } = usePromptOptimizeTasks({
		// 同一段落可能同时在优化图片和视频提示词，任务键带上 kind 才不会互相覆盖。
		onResult: (key, prompt) => onResult?.(stripKindPrefix(kind, key), prompt),
		scopeKey: `${projectId ?? "studio"}:${kind}:optimize`,
	});
	// isBusy 要读最新任务表，但 delegate 本身不该因为每次进度更新就重建。
	const tasksRef = useRef(tasks);
	tasksRef.current = tasks;
	const onResultRef = useRef(onResult);
	onResultRef.current = onResult;

	const context = useMemo(
		() => ({
			catalog: modelCatalog,
			codexAvailable: setup.codexAvailable,
			conversationId: setup.conversationId,
			conversationScopeId: setup.conversationScopeId,
			conversationTitle: setup.conversationTitle,
			localAgents: setup.localAgents,
			preferCodex: setup.codexAvailable && !setup.preferredModel,
			projectId,
			promptKind: kind,
			route: setup.preferredModel?.route,
			systemInstruction: setup.systemInstruction,
		}),
		[
			kind,
			modelCatalog,
			projectId,
			setup.codexAvailable,
			setup.conversationId,
			setup.conversationScopeId,
			setup.conversationTitle,
			setup.localAgents,
			setup.preferredModel,
			setup.systemInstruction,
		],
	);

	const delegate = useMemo<PromptOptimizeDelegate>(
		() => ({
			isBusy: (targetKey) =>
				tasksRef.current[withKindPrefix(kind, targetKey)]?.status === "optimizing",
			// 只有用户点「停止」才走这里：超时由中心自己判，不经过这个入口。
			cancel: (targetKey) => cancel(withKindPrefix(kind, targetKey)),
			startedAt: (targetKey) => tasksRef.current[withKindPrefix(kind, targetKey)]?.startedAt,
			optimize: async (targetKey, input, appendPrompt) => {
				const target = targets.find((item) => item.key === targetKey);
				if (!target) return null;
				const task = await start({
					context,
					target: {
						...input,
						capabilityId: target.capabilityId,
						documentContext: target.documentContext,
						key: withKindPrefix(kind, target.key),
						title: target.title,
					},
				});
				const prompt =
					task?.status === "done" && task.prompt
						? appendPromptOptimizeText(appendPrompt ?? "", task.prompt)
						: null;
				/*
				 * 面板可能已经被卸载（用户切走了），这时没人把返回值写回输入框。
				 * 所以带追加的终稿要在这里补一次草稿写入，切回来才能看到完整结果。
				 */
				if (prompt && prompt !== task?.prompt) onResultRef.current?.(target.key, prompt);
				return prompt;
			},
		}),
		[cancel, context, kind, start, targets],
	);

	const optimizeStatusByTarget = useMemo(() => {
		const statusById: Record<string, "done" | "error" | "optimizing"> = {};
		for (const [key, task] of Object.entries(tasks)) {
			if (task.status !== "done" && task.status !== "error" && task.status !== "optimizing")
				continue;
			statusById[stripKindPrefix(kind, key)] = task.status;
		}
		return statusById;
	}, [kind, tasks]);

	return {
		delegate,
		isRunning,
		optimizeStatusByTarget,
		tasks,
	};
};
