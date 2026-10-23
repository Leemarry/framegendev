import { describe, expect, it } from "vitest";
import {
	documentSectionVersions,
	extractDocumentSectionContent,
	replaceDocumentSectionContent,
} from "./document-section-history";

const markdown = [
	"# 剧本",
	"",
	"<!-- section-id: section_a -->",
	"## 第一场",
	"旧内容",
	"",
	"<!-- section-id: section_b -->",
	"## 第二场",
	"第二场内容",
].join("\n");

describe("document section history", () => {
	it("extracts and replaces only the target section", () => {
		expect(extractDocumentSectionContent(markdown, "doc", "section_a")).toBe("## 第一场\n旧内容");
		const next = replaceDocumentSectionContent(markdown, "doc", "section_a", "## 第一场\n新内容");
		expect(next).toContain("## 第一场\n新内容");
		expect(next).toContain("## 第二场\n第二场内容");
		expect(next).not.toContain("旧内容");
	});
	it("returns null for a missing section and filters unchanged versions", () => {
		expect(extractDocumentSectionContent(markdown, "doc", "missing")).toBeNull();
		const versions = [
			{
				hash: "h2",
				documentId: "doc",
				title: "剧本",
				content: markdown,
				path: "script.md",
				createdAt: "2026-10-23T00:00:00Z",
			},
			{
				hash: "h1",
				documentId: "doc",
				title: "剧本",
				content: markdown.replace("旧内容", "更旧内容"),
				path: "script.md",
				createdAt: "2026-10-22T00:00:00Z",
			},
		];
		expect(
			documentSectionVersions(versions, "doc", "section_a", "## 第一场\n旧内容"),
		).toMatchObject([{ hash: "h1", content: "## 第一场\n更旧内容" }]);
	});
});
