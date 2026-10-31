import { describe, expect, it } from "vitest";
import { parseSrt, toSrt } from "./srt-captions";

describe("SRT captions", () => {
	it("parses BOM, CRLF, optional indexes, comma/dot milliseconds and multiline text", () => {
		const source =
			"\uFEFF1\r\n00:00:01,250 --> 00:00:03,500\r\n第一行\r\n第二行\r\n\r\n" +
			"00:00:04.000 --> 00:00:05.125\r\nHello\r\n";
		expect(parseSrt(source)).toEqual([
			{ start: 1.25, end: 3.5, content: "第一行\n第二行" },
			{ start: 4, end: 5.125, content: "Hello" },
		]);
	});
	it("rejects malformed timing, empty content and inverted ranges", () => {
		expect(() => parseSrt("1\nnot a time\nHello")).toThrow("时间格式");
		expect(() => parseSrt("1\n00:00:01,000 --> 00:00:02,000\n")).toThrow("内容为空");
		expect(() => parseSrt("1\n00:00:02,000 --> 00:00:01,000\nHello")).toThrow(
			"结束时间必须晚于开始时间",
		);
		expect(() => parseSrt("")).toThrow("没有可导入");
	});
	it("serializes timeline cues with contiguous numbering", () => {
		const srt = toSrt([
			{ start: 5, end: 6.5, content: "B" },
			{ start: 1.25, end: 3, content: "A\nline" },
		]);
		expect(srt).toBe(
			"1\n00:00:01,250 --> 00:00:03,000\nA\nline\n\n" + "2\n00:00:05,000 --> 00:00:06,500\nB\n",
		);
	});
});
