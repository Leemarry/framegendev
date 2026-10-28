/**
 * 导演台的轻量 AI 辅助搭建。
 *
 * 这里不把自然语言写进持久化结构，也不伪造模型调用：先用一套稳定的意图提取
 * 把用户描述翻译成可继续编辑的基础场景。后续接入远端模型时，只需要替换这层
 * 的意图提取，UI 和项目数据仍走同一套操作入口。
 */

import type { DirectorProject } from "../model/document";
import { addCharacter, addGeometry, addCamera, updateCamera } from "./project-operations";
import type { GeometryKind } from "../spec/scene";

export interface AssistantSceneResult {
	project: DirectorProject;
	summary: string;
}

const countFromPrompt = (prompt: string): number => {
	if (/(?:四|4)个|四人|群像|多人/u.test(prompt)) return 4;
	if (/(?:三|3)个|三人/u.test(prompt)) return 3;
	if (/(?:两|二|2)个|两人|双人/u.test(prompt)) return 2;
	return 1;
};

const geometryFromPrompt = (prompt: string): GeometryKind | null => {
	if (/(?:球|圆)/u.test(prompt)) return "sphere";
	if (/(?:柱|立柱)/u.test(prompt)) return "cylinder";
	if (/(?:锥|金字塔)/u.test(prompt)) return "cone";
	if (/(?:环|圆环)/u.test(prompt)) return "torus";
	if (/(?:桌|椅|柜|墙|门|道具|办公室|房间|室内)/u.test(prompt)) return "box";
	return null;
};

type CameraIntent = { label: string; deltaZ: number; fov?: number };

/** 把常见镜头词翻译成一条可撤销的机位微调；未提到镜头时保持用户当前机位。 */
const cameraIntentFromPrompt = (prompt: string): CameraIntent | null => {
	if (/(?:特写|近景|近一点|靠近|推近)/u.test(prompt)) {
		return { label: "机位推近", deltaZ: -1.4, fov: 42 };
	}
	if (/(?:远景|全景|远一点|拉远)/u.test(prompt)) {
		return { label: "机位拉远", deltaZ: 2.2, fov: 60 };
	}
	if (/中景/u.test(prompt)) return { label: "中景机位", deltaZ: 0, fov: 50 };
	return null;
};

/**
 * 根据一句场景描述补齐最小可用场景。
 *
 * 只补缺的对象：已有角色、机位和道具不会被清空或覆盖，用户可以反复追问而
 * 不会丢掉手工调整。返回的摘要直接显示在助手对话里，帮助用户理解做了什么。
 */
export const buildAssistantScene = (
	project: DirectorProject,
	prompt: string,
): AssistantSceneResult => {
	const text = prompt.trim();
	if (!text) return { project, summary: "请先描述地点、人物或镜头。" };

	let next = project;
	const beforeCharacters = next.objects.filter((object) => object.kind === "character").length;
	const desiredCharacters = Math.max(beforeCharacters, countFromPrompt(text));
	while (next.objects.filter((object) => object.kind === "character").length < desiredCharacters) {
		next = addCharacter(next);
	}

	const addedCamera = next.cameras.length === 0;
	if (addedCamera) next = addCamera(next);
	const cameraIntent = cameraIntentFromPrompt(text);
	const activeCamera = next.cameras.find(
		(camera) => camera.id === (next.activeCameraId ?? next.cameras[0]?.id),
	);
	if (cameraIntent && activeCamera) {
		const position = [...activeCamera.transform.position] as [number, number, number];
		position[2] = Math.max(1.6, position[2] + cameraIntent.deltaZ);
		next = updateCamera(next, activeCamera.id, {
			fov: cameraIntent.fov,
			transform: { ...activeCamera.transform, position },
		});
	}

	const geometry = geometryFromPrompt(text);
	const addedGeometry = Boolean(geometry) && !next.objects.some((object) => object.kind === "prop");
	if (geometry && addedGeometry) next = addGeometry(next, geometry);

	const changes: string[] = [];
	const characterDelta = desiredCharacters - beforeCharacters;
	if (characterDelta > 0) changes.push(`角色 +${characterDelta}`);
	if (addedCamera) changes.push("主机位");
	if (addedGeometry && geometry) changes.push(`道具（${geometry === "box" ? "方体" : geometry}）`);
	if (cameraIntent) changes.push(cameraIntent.label);
	if (changes.length === 0) {
		return {
			project: next,
			summary:
				"基础场景已经存在。我保留了现有布置，你可以继续描述“把机位移近一点”或“再加一个角色”。",
		};
	}
	return {
		project: next,
		summary: `已按描述补好基础场景：${changes.join("、")}。现在可以在视口里拖动、改姿势和调整机位。`,
	};
};
