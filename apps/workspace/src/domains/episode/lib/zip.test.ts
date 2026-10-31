import { describe, expect, it } from "vitest";
import { zipStore } from "./zip";

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe("zipStore", () => {
	it("writes store-only entries with UTF-8 names and a central directory", () => {
		const bytes = zipStore([
			{ name: "第一段.mp4", data: new Uint8Array([1, 2, 3]) },
			{ name: "second.txt", data: new TextEncoder().encode("hello") },
		]);
		const view = new DataView(bytes.buffer);
		expect(view.getUint32(0, true)).toBe(0x04034b50);
		const firstNameLength = view.getUint16(26, true);
		expect(decode(bytes.slice(30, 30 + firstNameLength))).toBe("第一段.mp4");
		expect(bytes.slice(30 + firstNameLength, 30 + firstNameLength + 3)).toEqual(
			new Uint8Array([1, 2, 3]),
		);
		expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
		expect(view.getUint16(bytes.length - 12, true)).toBe(2);
		expect(decode(bytes)).toContain("second.txt");
	});

	it("deduplicates names and rejects an empty archive", () => {
		const bytes = zipStore([
			{ name: "same.mp4", data: new Uint8Array([1]) },
			{ name: "same.mp4", data: new Uint8Array([2]) },
		]);
		expect(decode(bytes)).toContain("same (1).mp4");
		expect(() => zipStore([])).toThrow("ZIP 至少需要一个文件");
	});
});
