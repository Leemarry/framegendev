/**
 * 导演台节点配置的读写约定。
 *
 * 唯一规则：**只增不改**。新数据写在 `params.directorStage`，
 * 旧 `params.director`（老引擎的文档）和别的参数一律原样保留，
 * 否则用户升级一次就丢一次旧场景。
 */

import {
	createDefaultProject,
	parseDirectorStage,
	type DirectorProject,
	type DirectorStageDocument,
} from "../director-stage/model/document";
import { convertLegacyDirector } from "../director-stage/model/legacy-import";

/** 节点配置里我们关心得上的最小形状；其余字段原样带过。 */
export interface DirectorStageConfig {
	params?: Record<string, unknown>;
	[key: string]: unknown;
}

/** 从节点配置取出导演台文档的原始值（可能是旧数据、坏数据或 `undefined`）。 */
export const readDirectorStageConfig = (config: unknown): unknown => {
	const params = (config as DirectorStageConfig | undefined)?.params;
	return params?.directorStage;
};

/** 老引擎的文档键；只读，永远不改写。 */
export const readLegacyDirectorConfig = (config: unknown): unknown => {
	const params = (config as DirectorStageConfig | undefined)?.params;
	return params?.director;
};

/**
 * 把新的导演台文档并进节点配置。
 *
 * 用展开而不是重建：节点配置里还有提示词、模型、引用等一堆字段，
 * 按白名单重建等于把它们全抹掉。
 */
export const mergeDirectorStageConfig = (
	config: unknown,
	document: DirectorStageDocument,
): DirectorStageConfig => {
	const source = (config ?? {}) as DirectorStageConfig;
	return {
		...source,
		params: { ...source.params, directorStage: document },
	};
};

/**
 * 打开导演台时该显示什么。
 *
 * 三种情况必须分清，否则用户会看到一个"坏了"的工作台：
 * - 从来没有数据（新节点、或老引擎只在 `params.director` 里存过东西）→ 给一张空白场景；
 * - 数据能读 → 用里面那份项目；
 * - 有数据但读不出来 → 报错并保留原文，绝不拿空白覆盖。
 */
export interface DirectorStageOpenState {
	/** 可编辑的项目；解析失败时为 `null`。 */
	project: DirectorProject | null;
	/** 解析失败的原因；其余情况为 `null`。 */
	error: string | null;
	/** 这次打开的场景是从老引擎文档转过来的（界面上要如实告知）。 */
	importedFromLegacy: boolean;
}

/**
 * 打开导演台时该显示什么。
 *
 * 四种情况必须分清，否则用户会看到一个"坏了"的工作台：
 * - 新版没数据、老版有 → 把老场景转过来，并标记来源；
 * - 两边都没数据（全新节点）→ 给一张空白场景；
 * - 新版数据能读 → 用里面那份项目；
 * - 新版有数据但读不出来 → 报错并保留原文，绝不拿空白覆盖。
 *
 * 注意"没数据"和"读不出来"是两件事：前者是常态，后者才需要报警。
 */
export const resolveDirectorStageState = (
	raw: unknown,
	legacyRaw: unknown = undefined,
): DirectorStageOpenState => {
	if (raw === null || raw === undefined) {
		const imported = convertLegacyDirector(legacyRaw);
		if (imported) {
			return { project: imported.project, error: null, importedFromLegacy: true };
		}
		return { project: createDefaultProject(), error: null, importedFromLegacy: false };
	}
	const parsed = parseDirectorStage(raw);
	if (parsed.ok)
		return { project: parsed.document.project, error: null, importedFromLegacy: false };
	return { project: null, error: parsed.error, importedFromLegacy: false };
};
