import { beforeEach, describe, expect, it } from "vitest";
import {
	normalizeSoftFirstFrameMap,
	softFirstFrameScopeKey,
	useSoftFirstFrameStore,
} from "./soft-first-frame-store";

describe("soft first frame store", () => {
	beforeEach(() => {
		useSoftFirstFrameStore.setState({ byScope: {} });
	});

	it("按分镜保存，同一分镜覆盖、不同分镜互不影响", () => {
		useSoftFirstFrameStore.getState().setSoftFirstFrame("section-a", {
			ref: "asset-end",
			fromShot: "镜01",
		});
		useSoftFirstFrameStore.getState().setSoftFirstFrame("section-b", { ref: "asset-end-2" });

		expect(useSoftFirstFrameStore.getState().byScope).toEqual({
			"section-a": { ref: "asset-end", fromShot: "镜01" },
			"section-b": { ref: "asset-end-2" },
		});

		useSoftFirstFrameStore.getState().setSoftFirstFrame("section-a", {
			ref: "asset-end-3",
			url: "/end.png",
		});

		expect(useSoftFirstFrameStore.getState().byScope["section-a"]).toEqual({
			ref: "asset-end-3",
			url: "/end.png",
		});
	});

	it("传 null 或空 ref 只清掉这一格，空 scope 不写脏键", () => {
		useSoftFirstFrameStore.getState().setSoftFirstFrame("section-a", { ref: "asset-end" });
		useSoftFirstFrameStore.getState().setSoftFirstFrame("section-b", { ref: "asset-end-2" });
		useSoftFirstFrameStore.getState().setSoftFirstFrame("section-a", null);
		useSoftFirstFrameStore.getState().setSoftFirstFrame("section-b", { ref: "  " });
		useSoftFirstFrameStore.getState().setSoftFirstFrame("  ", { ref: "asset-end" });

		expect(useSoftFirstFrameStore.getState().byScope).toEqual({});
	});

	it("scope 优先取分镜 id，没有分镜时退回历史作用域", () => {
		expect(softFirstFrameScopeKey({ sectionId: "s1", historyScopeId: "h1" })).toBe("s1");
		expect(softFirstFrameScopeKey({ sectionId: "  ", historyScopeId: "h1" })).toBe("h1");
		expect(softFirstFrameScopeKey({})).toBe("");
	});

	it("读回本地数据时丢掉形状不对的条目，不让脏记录挡住整个分镜", () => {
		expect(normalizeSoftFirstFrameMap(null)).toEqual({});
		expect(
			normalizeSoftFirstFrameMap({
				"section-a": { ref: " asset-end ", url: " /end.png ", fromShot: " 镜01 " },
				"section-b": { ref: "" },
				"section-c": { ref: 42 },
				"section-d": null,
				"  ": { ref: "asset-x" },
			}),
		).toEqual({ "section-a": { ref: "asset-end", url: "/end.png", fromShot: "镜01" } });
	});
});
