import { describe, expect, it } from "vitest";

import { createDefaultStageDocument } from "../director-stage/model/document";
import {
	mergeDirectorStageConfig,
	readDirectorStageConfig,
	resolveDirectorStageState,
} from "./director-stage-config";

const document = createDefaultStageDocument(1_700_000_000_000);

describe("读导演台配置", () => {
	it("取到 params.directorStage", () => {
		expect(readDirectorStageConfig({ params: { directorStage: document } })).toBe(document);
	});

	it("配置缺失时返回 undefined，不抛错", () => {
		expect(readDirectorStageConfig(undefined)).toBeUndefined();
		expect(readDirectorStageConfig({})).toBeUndefined();
		expect(readDirectorStageConfig({ params: {} })).toBeUndefined();
	});
});

describe("合并导演台配置（只增不改）", () => {
	const legacy = {
		params: {
			// 老引擎的文档：升级后必须原样保留。
			director: { version: 1, plans: [{ id: "plan_1" }] },
			prompt: "向前走",
			modelId: "m-1",
		},
		outputs: { out: { dataType: "VIDEO", value: "a.mp4" } },
	};

	it("写入新键的同时保留旧键、提示词、模型与 outputs", () => {
		const merged = mergeDirectorStageConfig(legacy, document);
		expect(merged.params?.directorStage).toBe(document);
		expect(merged.params?.director).toEqual(legacy.params.director);
		expect(merged.params?.prompt).toBe("向前走");
		expect(merged.params?.modelId).toBe("m-1");
		expect(merged.outputs).toEqual(legacy.outputs);
	});

	it("不改动传入对象（不可变更新）", () => {
		const snapshot = JSON.stringify(legacy);
		mergeDirectorStageConfig(legacy, document);
		expect(JSON.stringify(legacy)).toBe(snapshot);
	});

	it("配置为空时也能合并出合法结构", () => {
		const merged = mergeDirectorStageConfig(undefined, document);
		expect(merged.params?.directorStage).toBe(document);
	});

	it("重复合并以最后一次为准，旧键仍在", () => {
		const once = mergeDirectorStageConfig(legacy, document);
		const second = createDefaultStageDocument(1_800_000_000_000);
		const twice = mergeDirectorStageConfig(once, second);
		expect(twice.params?.directorStage).toBe(second);
		expect(twice.params?.director).toEqual(legacy.params.director);
	});
});

describe("打开导演台时的三态判定", () => {
	it("从没存过数据 → 给一张空白场景，不报错", () => {
		const state = resolveDirectorStageState(undefined);
		expect(state.error).toBeNull();
		expect(state.project).not.toBeNull();
		// 默认项目自带一张基础场景，不是空数组。
		expect(state.project?.objects.length).toBeGreaterThan(0);
	});

	it("null 同样算全新场景", () => {
		const state = resolveDirectorStageState(null);
		expect(state.error).toBeNull();
		expect(state.project).not.toBeNull();
	});

	it("能读的数据 → 用里面那份项目", () => {
		const state = resolveDirectorStageState({ version: 1, project: { objects: [] } });
		expect(state.error).toBeNull();
		expect(state.project).not.toBeNull();
	});

	it("有数据但读不出来 → 报错且不给项目（绝不静默给空白）", () => {
		const state = resolveDirectorStageState({ version: 1, project: "坏掉的项目" });
		expect(state.project).toBeNull();
		expect(state.error).toBe("导演台数据缺少 project");
	});

	it("版本不认识 → 报错而不是覆盖", () => {
		const state = resolveDirectorStageState({ version: 99, project: { objects: [] } });
		expect(state.project).toBeNull();
		expect(state.error).toContain("不支持的导演台版本");
	});
});
