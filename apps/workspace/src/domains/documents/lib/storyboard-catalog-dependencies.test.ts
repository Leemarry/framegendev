import { describe, expect, it } from "vitest";
import type { MarkdownDocument } from "@/domains/documents/stores";
import type { GenerationTask } from "@/domains/generation/api/generation";
import {
	storyboardCatalogDependencies,
	storyboardMissingCatalogSections,
} from "./storyboard-catalog-dependencies";

const document = (overrides: Partial<MarkdownDocument>): MarkdownDocument =>
	({
		category: "character",
		content: "",
		id: "doc-characters",
		title: "角色设定",
		version: 1,
		...overrides,
	}) as MarkdownDocument;

const shotMarkdown = (mentions: string[]) =>
	["## 第 01 组 总时长：00:09", "", ...mentions].join("\n");

const completedTask = (overrides: Partial<GenerationTask>): GenerationTask =>
	({
		assets: [{ kind: "image", slotIndex: 0, url: "https://example.com/a.png" }],
		createdAt: "2026-10-21T00:00:00.000Z",
		documentId: "doc-characters",
		familyId: "family",
		id: "task-1",
		kind: "image",
		model: "model",
		modelId: "model-id",
		params: {},
		prompt: "prompt",
		projectId: "project-1",
		provider: "provider",
		referenceAssetIds: [],
		referenceUrls: [],
		retryCount: 0,
		routeId: "route",
		sectionId: "section_qingli",
		status: "completed",
		updatedAt: "2026-10-21T00:01:00.000Z",
		usage: { cachedTokens: 0, inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 },
		versionId: "version",
		...overrides,
	}) as GenerationTask;

describe("storyboardCatalogDependencies", () => {
	it("lists the catalog sections a shot references", () => {
		const report = storyboardCatalogDependencies({
			document: document({ category: "storyboard", id: "doc-storyboard" }),
			documents: [
				document({ category: "storyboard", id: "doc-storyboard" }),
				document({ category: "character", id: "doc-characters" }),
			],
			markdown: shotMarkdown([
				"@[青璃](mention://doc-characters/section_qingli)",
				"@[钱袋](mention://doc-props/section_pouch)",
			]),
			projectId: "project-1",
			sectionId: "section_shot_01",
			tasks: [],
		});
		// doc-props 不在文档列表里，无法确认类别，因此不进入依赖。
		expect(report.dependencies).toHaveLength(1);
		expect(report.dependencies[0]).toMatchObject({
			category: "character",
			documentId: "doc-characters",
			ready: false,
			sectionId: "section_qingli",
		});
		expect(report.ready).toBe(false);
	});

	it("marks a dependency ready when it already has a generated image", () => {
		const report = storyboardCatalogDependencies({
			document: document({ category: "storyboard", id: "doc-storyboard" }),
			documents: [
				document({ category: "storyboard", id: "doc-storyboard" }),
				document({ category: "character", id: "doc-characters" }),
			],
			markdown: shotMarkdown(["@[青璃](mention://doc-characters/section_qingli)"]),
			projectId: "project-1",
			sectionId: "section_shot_01",
			tasks: [completedTask({})],
		});
		expect(report.ready).toBe(true);
		expect(report.dependencies[0]?.versionCount).toBe(1);
		expect(report.missing).toEqual([]);
	});

	it("marks a dependency ready when it has a selected primary image", () => {
		const report = storyboardCatalogDependencies({
			document: document({ category: "storyboard", id: "doc-storyboard" }),
			documents: [
				document({ category: "storyboard", id: "doc-storyboard" }),
				document({ category: "character", id: "doc-characters" }),
			],
			markdown: shotMarkdown(["@[青璃](mention://doc-characters/section_qingli)"]),
			projectId: "project-1",
			sectionId: "section_shot_01",
			selectedAssets: [
				{
					assetIndex: 0,
					id: "asset-1",
					kind: "image",
					resourceId: "section_qingli",
					resourceType: "character",
					sourceDocumentId: "doc-characters",
				},
			],
			tasks: [],
		});
		expect(report.ready).toBe(true);
	});

	it("ignores references to screenplay documents and to itself", () => {
		const report = storyboardCatalogDependencies({
			document: document({ category: "storyboard", id: "doc-storyboard" }),
			documents: [
				document({ category: "storyboard", id: "doc-storyboard" }),
				document({ category: "screenplay", id: "doc-screenplay", title: "剧本" }),
			],
			markdown: shotMarkdown([
				"@[1-1 水下](mention://doc-screenplay/section_1_1)",
				"@[本组](mention://doc-storyboard/section_shot_01)",
			]),
			projectId: "project-1",
			sectionId: "section_shot_01",
			tasks: [],
		});
		expect(report.dependencies).toEqual([]);
		expect(report.ready).toBe(true);
	});

	it("deduplicates the same referenced entity inside one shot", () => {
		const report = storyboardCatalogDependencies({
			document: document({ category: "storyboard", id: "doc-storyboard" }),
			documents: [
				document({ category: "storyboard", id: "doc-storyboard" }),
				document({ category: "character", id: "doc-characters" }),
			],
			markdown: shotMarkdown([
				"@[青璃](mention://doc-characters/section_qingli)",
				"@[青璃](mention://doc-characters/section_qingli)",
			]),
			projectId: "project-1",
			sectionId: "section_shot_01",
			tasks: [],
		});
		expect(report.dependencies).toHaveLength(1);
	});
});

describe("storyboardMissingCatalogSections", () => {
	it("collects each missing entity once across shots", () => {
		const shot = (sectionId: string, entitySection: string) =>
			storyboardCatalogDependencies({
				document: document({ category: "storyboard", id: "doc-storyboard" }),
				documents: [
					document({ category: "storyboard", id: "doc-storyboard" }),
					document({ category: "character", id: "doc-characters" }),
				],
				markdown: shotMarkdown([`@[青璃](mention://doc-characters/${entitySection})`]),
				projectId: "project-1",
				sectionId,
				tasks: [],
			});

		expect(
			storyboardMissingCatalogSections([
				shot("section_shot_01", "section_qingli"),
				shot("section_shot_02", "section_qingli"),
			]),
		).toEqual([{ documentId: "doc-characters", sectionId: "section_qingli", title: "青璃" }]);
	});
});
