import { describe, expect, it } from "vitest";
import { formatClock } from "./media-clock";

describe("formatClock", () => {
	it("按 mm:ss 显示，秒补零", () => {
		expect(formatClock(0)).toBe("0:00");
		expect(formatClock(7)).toBe("0:07");
		expect(formatClock(67)).toBe("1:07");
		expect(formatClock(600)).toBe("10:00");
	});

	it("小数向下取整，不显示毫秒", () => {
		expect(formatClock(3.99)).toBe("0:03");
	});

	it("无效或负值回落 0:00，避免 NaN 出现在控件上", () => {
		expect(formatClock(Number.NaN)).toBe("0:00");
		expect(formatClock(Number.POSITIVE_INFINITY)).toBe("0:00");
		expect(formatClock(-5)).toBe("0:00");
	});
});
