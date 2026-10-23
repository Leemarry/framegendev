import { afterEach, describe, expect, it, vi } from "vitest";

import {
	assetStorageNotice,
	createAssetStore,
	createMemoryAssetStore,
	modelFileKind,
} from "./asset-store";

afterEach(() => {
	vi.unstubAllGlobals();
});

const buffer = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;

describe("模型格式判定", () => {
	it("识别 fbx 与 obj，大小写不敏感", () => {
		expect(modelFileKind("hero.fbx")).toBe("fbx");
		expect(modelFileKind("HERO.FBX")).toBe("fbx");
		expect(modelFileKind("props/chair.obj")).toBe("obj");
		expect(modelFileKind("robot.glb")).toBe("glb");
	});

	it("不支持的格式返回 null", () => {
		expect(modelFileKind("texture.png")).toBeNull();
		expect(modelFileKind("model.stl")).toBeNull();
		expect(modelFileKind("noext")).toBeNull();
	});
});

describe("内存素材存储", () => {
	it("写入后能读回同一份字节", async () => {
		const store = createMemoryAssetStore();
		await store.put("asset_01", buffer("hello"));
		const read = await store.get("asset_01");
		expect(read).toBeTruthy();
		expect(new TextDecoder().decode(read ?? new ArrayBuffer(0))).toBe("hello");
	});

	it("缺失的素材返回 null，不是抛错", async () => {
		const store = createMemoryAssetStore();
		expect(await store.get("asset_none")).toBeNull();
	});

	it("删除后读不到，且没有多余键", async () => {
		const store = createMemoryAssetStore();
		await store.put("asset_01", buffer("a"));
		await store.put("asset_02", buffer("b"));
		expect((await store.keys()).sort()).toEqual(["asset_01", "asset_02"]);
		await store.remove("asset_01");
		expect(await store.get("asset_01")).toBeNull();
		expect(await store.keys()).toEqual(["asset_02"]);
	});

	it("同 id 覆盖写入取最新", async () => {
		const store = createMemoryAssetStore();
		await store.put("asset_01", buffer("old"));
		await store.put("asset_01", buffer("new"));
		const read = await store.get("asset_01");
		expect(new TextDecoder().decode(read ?? new ArrayBuffer(0))).toBe("new");
	});
});

/**
 * 打包成桌面应用后，IndexedDB 可能整块不可用（策略禁用、磁盘满、不透明源）。
 * 这时必须退到内存继续能用，而不是让「导入模型」直接失败。
 */
describe("素材存储降级", () => {
	it("环境没有 indexedDB 时退到内存并能正常读写", async () => {
		vi.stubGlobal("indexedDB", undefined);
		const store = createAssetStore();
		await store.put("asset_01", buffer("memory-only"));
		const read = await store.get("asset_01");
		expect(new TextDecoder().decode(read ?? new ArrayBuffer(0))).toBe("memory-only");
		// 降级原因要能传给界面，用户才知道「重启会丢」。
		expect(assetStorageNotice()).toContain("IndexedDB");
	});

	it("indexedDB 存在但打不开时同样退到内存，不抛错", async () => {
		// 模拟 open 失败：请求对象立刻回调 onerror。
		vi.stubGlobal("indexedDB", {
			open: () => {
				const request = {
					onerror: null as null | (() => void),
					result: null,
				};
				queueMicrotask(() => request.onerror?.());
				return request;
			},
		});
		const store = createAssetStore();
		await expect(store.put("asset_02", buffer("fallback"))).resolves.toBeUndefined();
		const read = await store.get("asset_02");
		expect(new TextDecoder().decode(read ?? new ArrayBuffer(0))).toBe("fallback");
		expect(assetStorageNotice()).toContain("重启后会丢失");
	});
});
