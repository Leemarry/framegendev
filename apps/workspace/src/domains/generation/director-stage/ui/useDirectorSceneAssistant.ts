/**
 * 导演台 AI 会话的唯一生成入口。
 *
 * 节点下方的快捷输入和导演台内聊天都调用这里；它只生成经过校验的场景计划，
 * 不直接写节点配置。真正的应用和写回仍由 `DirectorStageShell` 的 commit/undo 统一处理。
 */

import { useCallback, useEffect, useRef, useState } from "react";

import type { MarkdownSectionContext } from "@/domains/documents/components/tiptap/section-context";

import { generateDirectorScenePlan } from "../api/plan";
import type { DirectorProject } from "../model/document";
import type { DirectorScenePlan, DirectorScenePlanResponse } from "../model/scene-plan";
import {
	describeDirectorProjectForAssistant,
	isPristineDirectorProject,
} from "../state/assistant-scene";

export interface DirectorSceneAssistantResult {
	plan: DirectorScenePlan;
	summary: string;
}

const errorMessageOf = (error: unknown): string => {
	if (typeof error === "object" && error !== null && "message" in error) {
		const message = (error as { message?: unknown }).message;
		if (typeof message === "string" && message.trim()) return message;
	}
	if (error instanceof Error && error.message.trim()) return error.message;
	return "AI 场景助手调用失败，请稍后重试。";
};

const isUsableResponse = (
	value: DirectorScenePlanResponse | undefined,
): value is DirectorScenePlanResponse =>
	Boolean(
		value &&
		typeof value.summary === "string" &&
		value.plan &&
		Array.isArray(value.plan.characters) &&
		Array.isArray(value.plan.props) &&
		Array.isArray(value.plan.cameras),
	);

export const useDirectorSceneAssistant = ({
	projectId,
	storyboard,
}: {
	projectId?: string | null;
	storyboard?: MarkdownSectionContext | null;
}) => {
	const [isGenerating, setIsGenerating] = useState(false);
	const abortRef = useRef<AbortController | null>(null);

	const cancel = useCallback(() => {
		abortRef.current?.abort();
		abortRef.current = null;
		setIsGenerating(false);
	}, []);

	useEffect(
		() => () => {
			abortRef.current?.abort();
			abortRef.current = null;
		},
		[],
	);

	const generate = useCallback(
		async (
			prompt: string,
			project: DirectorProject,
			skill?: string,
			previousPlan?: DirectorScenePlan,
		): Promise<DirectorSceneAssistantResult> => {
			const basePrompt = prompt.trim();
			const hasStoryboard = Boolean(storyboard?.plainText?.trim() || storyboard?.markdown?.trim());
			if (!basePrompt && !hasStoryboard) {
				throw new Error("请先输入场景要求，或关联一个分镜片段。");
			}
			const requestPrompt = [
				basePrompt || (hasStoryboard ? "按当前分镜搭建基础场景，并给一个可继续编辑的主机位。" : ""),
				previousPlan
					? `【待修改的计划草稿】\n${JSON.stringify(previousPlan)}\n【草稿结束】\n请基于上述草稿处理本次要求，返回修改后的完整计划，保留不需要更改的草稿内容。`
					: "",
				skill?.trim() ? `【使用技能】/${skill.trim()}` : "",
			]
				.filter(Boolean)
				.join("\n\n");
			if (Array.from(requestPrompt).length > 6000) {
				throw new Error("计划草稿和本次要求合计过长，请精简后重试；现有草稿仍然保留。");
			}
			if (!projectId?.trim()) {
				throw new Error("缺少项目上下文，无法调用 AI 场景助手。");
			}

			abortRef.current?.abort();
			const controller = new AbortController();
			abortRef.current = controller;
			setIsGenerating(true);
			try {
				const response = await generateDirectorScenePlan(
					projectId,
					{
						prompt: requestPrompt || "按当前分镜搭建基础场景，并给一个可继续编辑的主机位。",
						storyboard: storyboard
							? {
									headingText: storyboard.headingText,
									markdown: storyboard.markdown,
									plainText: storyboard.plainText,
								}
							: undefined,
						existingScene: isPristineDirectorProject(project)
							? undefined
							: describeDirectorProjectForAssistant(project),
					},
					controller.signal,
				);
				if (!isUsableResponse(response)) {
					throw new Error("服务端返回的场景计划不完整，请重试。");
				}
				return {
					plan: response.plan,
					summary: response.summary.trim() || "已生成场景计划，请预览后应用。",
				};
			} catch (caught) {
				if (controller.signal.aborted) throw new DOMException("Aborted", "AbortError");
				const message = errorMessageOf(caught);
				throw new Error(message);
			} finally {
				if (abortRef.current === controller) {
					abortRef.current = null;
					setIsGenerating(false);
				}
			}
		},
		[projectId, storyboard],
	);

	return { generate, cancel, isGenerating };
};
