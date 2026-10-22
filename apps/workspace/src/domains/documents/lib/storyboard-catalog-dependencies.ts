import type { GenerationTask, SelectedGenerationAsset } from "@/domains/generation/api/generation";
import type { MarkdownDocument } from "@/domains/documents/stores";
import {
	mentionReferenceKey,
	parseMentionsFromMarkdown,
} from "@/domains/documents/lib/mention-resolver";
import { documentGenerationVersions } from "@/domains/generation/lib/document-generation-history";

// 分镜 → 设定册的依赖解析：分镜章节正文里 @ 到的角色／场景／道具章节，
// 才是这一格真正需要的参考图。缺图的依赖项就是「先补出图、再出视频」的待办。
//
// 只用既有的 mention href（携带 documentId + blockId）和既有任务历史判断，
// 不新增接口、不写文档，也不按标题匹配（同名跨册会因此指错，见设计报告 C2）。
export interface StoryboardCatalogDependency {
	documentId: string;
	sectionId: string;
	title: string;
	category: string;
	ready: boolean;
	versionCount: number;
}

export interface StoryboardCatalogDependencyReport {
	sectionId: string;
	dependencies: StoryboardCatalogDependency[];
	missing: StoryboardCatalogDependency[];
	ready: boolean;
}

const catalogDependencyCategories = new Set(["character", "scene", "prop"]);

const mentionsOfSection = (markdown: string) =>
	parseMentionsFromMarkdown(markdown).filter((reference) => reference.kind === "section");

export const storyboardCatalogDependencies = (options: {
	projectId: string;
	document: MarkdownDocument;
	sectionId: string;
	markdown: string;
	documents: readonly MarkdownDocument[];
	tasks: readonly GenerationTask[];
	selectedAssets?: readonly SelectedGenerationAsset[];
}): StoryboardCatalogDependencyReport => {
	const { documents, markdown, projectId, sectionId, tasks } = options;
	const selectedAssets = options.selectedAssets ?? [];
	const seen = new Set<string>();
	const dependencies: StoryboardCatalogDependency[] = [];

	for (const reference of mentionsOfSection(markdown)) {
		if (reference.documentId === options.document.id) continue;
		const document = documents.find((item) => item.id === reference.documentId);
		if (!document) continue;
		const category = document.category ?? "";
		if (!catalogDependencyCategories.has(category)) continue;

		const key = mentionReferenceKey(reference);
		if (seen.has(key)) continue;
		seen.add(key);

		const entitySectionId = reference.blockId ?? "";
		if (!entitySectionId) continue;
		const versionCount = documentGenerationVersions(
			[...tasks],
			projectId,
			document.id,
			entitySectionId,
		).length;
		const hasPrimary = selectedAssets.some(
			(asset) =>
				asset.sourceDocumentId?.trim() === document.id &&
				asset.resourceId?.trim() === entitySectionId &&
				asset.kind === "image",
		);
		dependencies.push({
			category,
			documentId: document.id,
			ready: versionCount > 0 || hasPrimary,
			sectionId: entitySectionId,
			title: reference.title || document.title,
			versionCount,
		});
	}

	const missing = dependencies.filter((dependency) => !dependency.ready);
	return {
		dependencies,
		missing,
		ready: missing.length === 0,
		sectionId,
	};
};

// 一次分镜册的批量前置检查：把每一格的依赖汇总成「必须先去出图的实体章节」。
export const storyboardMissingCatalogSections = (
	reports: readonly StoryboardCatalogDependencyReport[],
) => {
	const missing = new Map<string, { documentId: string; sectionId: string; title: string }[]>();
	for (const report of reports) {
		for (const dependency of report.missing) {
			const key = `${dependency.documentId}\u0000${dependency.sectionId}`;
			const entry = missing.get(key) ?? [];
			entry.push({
				documentId: dependency.documentId,
				sectionId: dependency.sectionId,
				title: dependency.title,
			});
			missing.set(key, entry);
		}
	}
	return [...missing.values()].map((entry) => entry[0]).filter(Boolean);
};
