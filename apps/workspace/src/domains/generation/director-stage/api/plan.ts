/**
 * 导演台 AI 场景计划 API。
 *
 * 走项目级接口，服务端使用已配置的文本模型或 Codex；接口只返回计划，
 * 不写 workflow 节点，应用计划仍由前端现有纯函数完成。
 */

import httpClient from "@/shared/lib/http";

import type { DirectorScenePlanResponse } from "../model/scene-plan";

const directorStagePlanTimeoutMs = 130_000;

export interface DirectorStagePlanRequest {
	prompt: string;
	storyboard?: {
		headingText?: string;
		markdown?: string;
		plainText?: string;
	};
	/** 当前场景的紧凑文字摘要，仅用于增量修改。 */
	existingScene?: string;
	executor?: "auto" | "route" | "codex";
	routeId?: string;
	model?: string;
}

/** 生成一份经过服务端校验的场景计划。 */
export const generateDirectorScenePlan = async (
	projectId: string,
	request: DirectorStagePlanRequest,
	signal?: AbortSignal,
): Promise<DirectorScenePlanResponse> => {
	const response = await httpClient.post<DirectorScenePlanResponse>(
		`/projects/${encodeURIComponent(projectId)}/director-stage/plan`,
		request,
		{ signal, timeout: directorStagePlanTimeoutMs },
	);
	return response.data;
};
