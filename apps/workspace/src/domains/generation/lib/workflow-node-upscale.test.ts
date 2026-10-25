import { describe, expect, it } from "vitest";
import { resolveAutoUpscale } from "./workflow-node-upscale";

const base = {
	nodeId: "node-1",
	status: "succeeded" as const,
	previousStatus: "generating" as const,
	config: { scale: 2 as const, dtype: "fp8" as const, auto: true },
	assetId: "asset-1",
	outputKind: "video" as const,
	seen: new Set<string>(),
};

describe("自动超分触发条件", () => {
	it("开关打开且刚生成成功时触发一次", () => {
		const decision = resolveAutoUpscale(base);
		expect(decision?.key).toBe("node-1:asset-1");
		expect(decision?.params).toEqual({ scale: 2, dtype: "fp8" });
	});

	it("图片不带精度参数", () => {
		const decision = resolveAutoUpscale({ ...base, outputKind: "image" });
		expect(decision?.params).toEqual({ scale: 2, dtype: undefined });
	});

	it("4 倍按节点配置走", () => {
		const decision = resolveAutoUpscale({ ...base, config: { scale: 4, auto: true } });
		expect(decision?.params.scale).toBe(4);
	});

	it("开关关闭时不触发", () => {
		expect(resolveAutoUpscale({ ...base, config: { scale: 2 } })).toBeNull();
	});

	it("没有素材 ID 时不触发", () => {
		expect(resolveAutoUpscale({ ...base, assetId: undefined })).toBeNull();
	});

	it("刷新页面重放历史状态不触发", () => {
		expect(resolveAutoUpscale({ ...base, previousStatus: "succeeded" })).toBeNull();
	});

	it("同一份素材只触发一次", () => {
		expect(resolveAutoUpscale({ ...base, seen: new Set(["node-1:asset-1"]) })).toBeNull();
	});
});
