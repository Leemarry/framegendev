/**
 * 导演台 AI 场景计划的线上契约。
 *
 * 服务端 `services/server/internal/service/directorstage` 负责模型调用、
 * JSON 提取、枚举校验和数值夹紧；这里只描述客户端能收到的结构。
 * 计划是 upsert：只新增/修改列出的对象，不包含删除指令。
 */

import type { Vec3 } from "../spec/types";

export interface DirectorScenePlanSettings {
	backgroundColor?: string;
	groundOpacity?: number;
	showGround?: boolean;
	showGrid?: boolean;
}

export interface DirectorScenePlanKeyframe {
	time: number;
	position?: Vec3;
	rotation?: Vec3;
	pose?: string;
	fov?: number;
}

export interface DirectorScenePlanCharacter {
	name: string;
	bodyType?: string;
	color?: string;
	position?: Vec3;
	rotation?: Vec3;
	/** 角色整体缩放，0.2–3。 */
	scale?: number;
	pose?: string;
	keyframes?: DirectorScenePlanKeyframe[];
}

export interface DirectorScenePlanProp {
	name: string;
	geometry?: string;
	color?: string;
	position?: Vec3;
	rotation?: Vec3;
	scale?: Vec3;
}

export interface DirectorScenePlanCamera {
	name: string;
	position?: Vec3;
	target?: Vec3;
	fov?: number;
	active?: boolean;
	keyframes?: DirectorScenePlanKeyframe[];
}

export interface DirectorScenePlan {
	durationSeconds?: number;
	scene?: DirectorScenePlanSettings;
	characters: DirectorScenePlanCharacter[];
	props: DirectorScenePlanProp[];
	cameras: DirectorScenePlanCamera[];
}

export interface DirectorScenePlanResponse {
	summary: string;
	plan: DirectorScenePlan;
}
