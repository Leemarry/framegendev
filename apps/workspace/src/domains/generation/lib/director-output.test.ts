import { describe, expect, it } from "vitest";

import { directorOutputPatch } from "./director-output";

const shot = (id: string) => ({ id, kind: "image", url: `https://cdn/${id}.png` });
const clip = (id: string) => ({ id, kind: "video", url: `https://cdn/${id}.mp4` });

describe("导演台出图回填", () => {
	it("截图追加成本节点候选，已有候选不丢", () => {
		const data = { candidates: [{ url: "https://cdn/old.png", dataType: "IMAGE" as const }] };
		const patch = directorOutputPatch(data, [shot("a"), shot("b")]);

		expect(patch?.candidates?.map((candidate) => candidate.url)).toEqual([
			"https://cdn/old.png",
			"https://cdn/a.png",
			"https://cdn/b.png",
		]);
		expect(patch?.candidates?.[1]?.assetId).toBe("a");
	});

	// 「截图」是能力表里声明过的输出端口，必须回填，否则下游连上了也取不到值。
	it("截图写进 capture 端口，取最新一张", () => {
		const patch = directorOutputPatch({}, [shot("a"), shot("b")]);
		expect(patch?.outputs?.capture).toEqual({ dataType: "IMAGE", value: "https://cdn/b.png" });
	});

	it("视频写成本节点输出，其它输出保持原样", () => {
		const data = {
			outputs: { capture: { dataType: "IMAGE" as const, value: "https://cdn/a.png" } },
		};
		const patch = directorOutputPatch(data, [clip("v1")]);

		expect(patch?.outputs).toEqual({
			capture: { dataType: "IMAGE", value: "https://cdn/a.png" },
			video: { dataType: "VIDEO", value: "https://cdn/v1.mp4" },
		});
		expect(patch?.candidates).toBeUndefined();
	});

	it("截图和视频一起来时两个端口都写", () => {
		const patch = directorOutputPatch({}, [shot("a"), clip("v1")]);
		expect(patch?.candidates).toHaveLength(1);
		expect(patch?.outputs?.capture.value).toBe("https://cdn/a.png");
		expect(patch?.outputs?.video.value).toBe("https://cdn/v1.mp4");
	});

	it("没有产出就不返回补丁，避免无意义地更新节点", () => {
		expect(directorOutputPatch({ candidates: [] }, [])).toBeNull();
	});
});
