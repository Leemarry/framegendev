import { describe, expect, it } from "vitest";
import { markdownSectionPlainText } from "./markdown-section-context";

describe("markdownSectionPlainText", () => {
	it("strips an oversized data URI image line without overflowing", () => {
		const src = `data:image/png;base64,${"A".repeat(8_800_000)}`;
		const markdown = `## 林晓\n\n段前\n\n![](${src})\n\n段后`;

		expect(markdownSectionPlainText(markdown)).toBe("林晓\n\n段前\n\n段后");
	});
});
