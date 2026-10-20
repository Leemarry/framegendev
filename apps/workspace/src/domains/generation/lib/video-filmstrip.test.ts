import { describe, expect, it } from "vitest";
import { filmstripTimes } from "./video-filmstrip";

describe("filmstripTimes", () => {
	it("把整段均匀切成 count 个取样点，取每格中点", () => {
		expect(filmstripTimes(0, 10, 2)).toEqual([2.5, 7.5]);
		expect(filmstripTimes(0, 10, 5)).toEqual([1, 3, 5, 7, 9]);
	});

	it("按片段区间取样，而不是整段", () => {
		// 片段 4.00–6.00 秒取 4 帧 → 每 0.5 秒取中点
		expect(filmstripTimes(4, 6, 4)).toEqual([4.25, 4.75, 5.25, 5.75]);
	});

	it("最后一个取样点不越过区间终点，避免 seek 到片尾静帧", () => {
		const times = filmstripTimes(2, 2.01, 3);
		expect(times.every((time) => time < 2.01)).toBe(true);
	});

	it("区间非法或数量为 0 时返回空数组，调用方据此跳过抽帧", () => {
		expect(filmstripTimes(3, 3, 4)).toEqual([]);
		expect(filmstripTimes(5, 2, 4)).toEqual([]);
		expect(filmstripTimes(0, 10, 0)).toEqual([]);
	});

	it("起点为负时收敛到 0", () => {
		expect(filmstripTimes(-4, 4, 2)).toEqual([1, 3]);
	});
});
