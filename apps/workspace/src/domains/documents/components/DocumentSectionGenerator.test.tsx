import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaGenerationWorkspaceProps } from "@/domains/generation/components/MediaGenerationWorkspace";
import { DocumentSectionGenerator } from "@/domains/documents/components/DocumentSectionGenerator";
import type { MarkdownSectionContext } from "@/domains/documents/components/MarkdownHybridEditor";
import { useDocumentsStore } from "@/domains/documents/stores";
import type { MarkdownDocument } from "@/domains/documents/stores";
import type { SelectedGenerationAsset } from "@/domains/generation/api/generation";
import { useMediaGenerationStore } from "@/domains/generation/stores/media-generation";
import * as workspaceApi from "@/domains/workspace/api/workspace";

let capturedWorkspaceProps: MediaGenerationWorkspaceProps | null = null;

vi.mock("@/domains/generation/components/MediaGenerationWorkspace", () => ({
	MediaGenerationWorkspace: (props: MediaGenerationWorkspaceProps) => {
		capturedWorkspaceProps = props;
		const previewReferences = resolveReferencePreviewAssets(props);
		const referenceAssetIds = resolveReferenceAssetIds(props);
		const referenceBindings = resolveReferenceBindings(props);

		return (
			<div>
				<div data-testid="has-prompt-extras">
					{props.promptExtras === undefined ? "false" : "true"}
				</div>
				<div data-testid="reference-preview-count">{previewReferences.length}</div>
				<div data-testid="reference-asset-ids">{referenceAssetIds.join(",")}</div>
				<div data-testid="reference-bindings">{JSON.stringify(referenceBindings)}</div>
			</div>
		);
	},
}));

vi.mock("@/domains/projects/api/projects", () => ({
	getProjects: vi.fn(async () => ({ projects: [] })),
	projectsKey: "/projects",
}));

const baseDocument = (document: Partial<MarkdownDocument> & Pick<MarkdownDocument, "id">) => ({
	category: "screenplay" as const,
	comments: [],
	content: "",
	folderId: null,
	isDirty: false,
	parentId: null,
	sortOrder: 0,
	tags: [],
	title: document.id,
	updatedAt: "2026-06-18T00:00:00.000Z",
	version: 1,
	workbenchDraft: null,
	...document,
	id: document.id,
});

const section: MarkdownSectionContext = {
	blockId: "section_current",
	documentId: "story-doc",
	headingLevel: 2,
	headingOccurrence: 1,
	headingText: "第 01 组",
	markdown:
		"## 第 01 组\n\n动作：沈阔 @[沈阔（普通状态）](mention://character-doc/section_character?kind=section&category=character) 从水中下沉。",
	plainText: "第 01 组\n\n动作：沈阔 从水中下沉。",
	prompt:
		"## 第 01 组\n\n动作：沈阔 @[沈阔（普通状态）](mention://character-doc/section_character?kind=section&category=character) 从水中下沉。",
};

describe("DocumentSectionGenerator", () => {
	beforeEach(() => {
		capturedWorkspaceProps = null;
		useDocumentsStore.getState().hydrateWorkspaceDocuments({
			workspaceDir: "/workspace/project-a",
			projectId: "project-a",
			documents: [
				baseDocument({
					id: "story-doc",
					title: "故事",
					content: section.markdown,
				}),
				baseDocument({
					category: "character",
					id: "character-doc",
					title: "沈阔",
					content:
						"<!-- section-id: section_character -->\n## 沈阔（普通状态）\n\n23 岁男性。\n\n![沈阔图](</api/media/assets/ref-a/content>)",
				}),
			],
		});
	});

	afterEach(() => {
		cleanup();
		useDocumentsStore.getState().prepareWorkspaceLoad("reset");
		useMediaGenerationStore.setState({ optimisticStatuses: {} });
		vi.restoreAllMocks();
	});

	it("keeps the current main image and reference inputs synchronized while retaining referenced character images", () => {
		const childSection: MarkdownSectionContext = {
			...section,
			documentId: "characters",
			blockId: "section_child",
			headingText: "童年",
			markdown:
				"## 童年\n\n同一人 @[成年](mention://characters/section_adult?kind=section&category=character)",
		};
		useDocumentsStore.getState().hydrateWorkspaceDocuments({
			workspaceDir: "/workspace/project-a",
			projectId: "project-a",
			documents: [
				baseDocument({
					id: "characters",
					category: "character",
					content: `<!-- section-id: section_adult -->\n## 成年\n\n成年描述\n\n<!-- section-id: section_child -->\n${childSection.markdown}`,
				}),
			],
		});
		const adult = selectedGenerationAsset({
			id: "adult-selected",
			mediaAssetId: "adult-image",
			resourceId: "section_adult",
			resourceType: "character",
			sourceDocumentId: "characters",
			url: "/api/v1/media-assets/adult-image/content",
		});
		const child = selectedGenerationAsset({
			id: "child-selected",
			mediaAssetId: "child-image",
			resourceId: "section_child",
			resourceType: "character",
			sourceDocumentId: "characters",
			url: "/api/v1/media-assets/child-image/content",
		});
		const props = {
			kind: "image" as const,
			resolveLatestSection: false,
			section: childSection,
			onGenerationComplete: vi.fn(),
			onGenerationError: vi.fn(),
			onGenerationStart: vi.fn(),
		};
		const view = render(
			<DocumentSectionGenerator {...props} selectedGenerationAssets={[adult, child]} />,
		);
		expect(resolveReferenceAssetIds(capturedWorkspaceProps)).toEqual([
			"child-image",
			"adult-image",
		]);
		view.rerender(<DocumentSectionGenerator {...props} selectedGenerationAssets={[adult]} />);
		expect(resolveReferenceAssetIds(capturedWorkspaceProps)).toEqual(["adult-image"]);
		expect(
			resolveReferencePreviewAssets(capturedWorkspaceProps).map((asset) => asset.id),
		).not.toContain("child-image");
		view.rerender(
			<DocumentSectionGenerator {...props} selectedGenerationAssets={[adult, child]} />,
		);
		expect(resolveReferenceAssetIds(capturedWorkspaceProps)).toEqual([
			"child-image",
			"adult-image",
		]);
	});

	it("sends mention references while sending document context as the request source", () => {
		render(
			<DocumentSectionGenerator
				section={section}
				selectedAssetKeys={[]}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onToggleAsset={vi.fn()}
			/>,
		);

		expect(screen.getByTestId("has-prompt-extras").textContent).toBe("false");
		expect(screen.getByTestId("reference-preview-count").textContent).toBe("1");
		expect(screen.getByTestId("reference-asset-ids").textContent).toBe("ref-a");
		expect(JSON.parse(screen.getByTestId("reference-bindings").textContent ?? "[]")).toEqual([
			{
				assetId: "ref-a",
				blockId: "section_character",
				documentId: "character-doc",
				kind: "section",
				referenceName: "沈阔（普通状态）",
			},
		]);
		expect(capturedWorkspaceProps?.documentContext).toEqual({
			projectId: "project-a",
			documentId: "story-doc",
			sectionId: "section_current",
			documentVersion: 1,
		});
		expect(capturedWorkspaceProps?.extraPrompt).toBeUndefined();
		expect(capturedWorkspaceProps?.kind).toBe("image");
		expect(capturedWorkspaceProps?.onToggleAsset).toBeTruthy();
		expect(capturedWorkspaceProps?.projectId).toBe("project-a");
		expect(capturedWorkspaceProps?.sectionId).toBe("section_current");
		expect(capturedWorkspaceProps?.selectedAssetResourceId).toBe("section_current");
		expect(capturedWorkspaceProps?.selectedAssetSourceDocumentId).toBe("story-doc");
		expect(capturedWorkspaceProps?.selectedAssetTitle).toBe("第 01 组");
		expect(capturedWorkspaceProps?.selectedAssetKeysPersisted).toBe(false);
	});

	it("marks API-derived selection as already persisted", () => {
		render(
			<DocumentSectionGenerator
				section={section}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
			/>,
		);
		expect(capturedWorkspaceProps?.selectedAssetKeysPersisted).toBe(true);
	});

	it("opens audio generation with section asset selection", () => {
		render(
			<DocumentSectionGenerator
				kind="audio"
				section={section}
				selectedAssetKeys={["audio:existing"]}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onToggleAsset={vi.fn()}
			/>,
		);

		expect(capturedWorkspaceProps?.kind).toBe("audio");
		expect(capturedWorkspaceProps?.submitLabel).toBe("生成语音");
		expect(capturedWorkspaceProps?.selectedAssetKeys).toEqual(["audio:existing"]);
		expect(capturedWorkspaceProps?.selectedAssetTitle).toBe("第 01 组");
		expect(capturedWorkspaceProps?.onToggleAsset).toBeTruthy();
		expect(capturedWorkspaceProps?.historyScopeId).toContain(":audio");
	});

	it("opens video generation with section asset selection", () => {
		render(
			<DocumentSectionGenerator
				kind="video"
				section={section}
				selectedAssetKeys={["video:existing"]}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onToggleAsset={vi.fn()}
			/>,
		);

		expect(capturedWorkspaceProps?.kind).toBe("video");
		expect(capturedWorkspaceProps?.submitLabel).toBe("生成视频");
		expect(capturedWorkspaceProps?.selectedAssetKeys).toEqual(["video:existing"]);
		expect(capturedWorkspaceProps?.selectedAssetTitle).toBe("第 01 组");
		expect(capturedWorkspaceProps?.onToggleAsset).toBeTruthy();
		expect(capturedWorkspaceProps?.historyScopeId).toContain(":video");
	});

	it("derives video selection from project selected assets for the current section", () => {
		render(
			<DocumentSectionGenerator
				kind="video"
				section={section}
				selectedGenerationAssets={[
					selectedGenerationAsset({
						id: "selected-video-current",
						kind: "video",
						resourceId: "section_current",
						resourceType: "storyboard",
						sourceDocumentId: "story-doc",
						url: "/api/v1/media-assets/selected-video/content",
					}),
					selectedGenerationAsset({
						id: "selected-video-other",
						kind: "video",
						resourceId: "section_other",
						resourceType: "storyboard",
						sourceDocumentId: "story-doc",
						url: "/api/v1/media-assets/other-video/content",
					}),
				]}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onToggleAsset={vi.fn()}
			/>,
		);

		expect(capturedWorkspaceProps?.selectedAssetKeys).toEqual([
			"video:/api/v1/media-assets/selected-video/content",
		]);
	});

	it("opens video generation with the latest section title and mention references", () => {
		const staleSection: MarkdownSectionContext = {
			...section,
			markdown: "动作：沈阔 从水中下沉。",
			plainText: "动作：沈阔 从水中下沉。",
			prompt: "动作：沈阔 从水中下沉。",
		};

		render(
			<DocumentSectionGenerator
				kind="video"
				section={staleSection}
				selectedAssetKeys={[]}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onToggleAsset={vi.fn()}
			/>,
		);

		expect(capturedWorkspaceProps?.kind).toBe("video");
		expect(capturedWorkspaceProps?.initialPrompt).not.toContain("## 第 01 组");
		expect(capturedWorkspaceProps?.initialPrompt).toContain(
			"@[沈阔（普通状态）](mention://character-doc/section_character?kind=section&category=character)",
		);
		expect(screen.getByTestId("reference-preview-count").textContent).toBe("1");
	});

	it("uses selected generation assets as mention reference images", () => {
		useDocumentsStore.getState().hydrateWorkspaceDocuments({
			workspaceDir: "/workspace/project-a",
			projectId: "project-a",
			documents: [
				baseDocument({
					id: "story-doc",
					title: "故事",
					content: section.markdown,
				}),
				baseDocument({
					category: "character",
					id: "character-doc",
					title: "沈阔",
					content: "<!-- section-id: section_character -->\n## 沈阔（普通状态）\n\n23 岁男性。",
				}),
			],
		});

		render(
			<DocumentSectionGenerator
				kind="video"
				section={section}
				selectedAssetKeys={[]}
				selectedGenerationAssets={[
					selectedGenerationAsset({
						mediaAssetId: "selected-ref",
						resourceId: "section_character",
						resourceType: "character",
						sourceDocumentId: "character-doc",
						title: "沈阔选中图",
						url: "/api/v1/media-assets/selected-ref/content",
					}),
				]}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onToggleAsset={vi.fn()}
			/>,
		);

		const previewReferences = resolveReferencePreviewAssets(capturedWorkspaceProps);
		const referenceAssetIds = resolveReferenceAssetIds(capturedWorkspaceProps);
		const referenceBindings = resolveReferenceBindings(capturedWorkspaceProps);

		expect(screen.getByTestId("reference-preview-count").textContent).toBe("1");
		expect(previewReferences[0]?.url).toBe("/api/v1/media-assets/selected-ref/content");
		expect(referenceAssetIds).toEqual(["selected-ref"]);
		expect(referenceBindings).toEqual([
			{
				assetId: "selected-ref",
				blockId: "section_character",
				documentId: "character-doc",
				kind: "section",
				referenceName: "沈阔（普通状态）",
			},
		]);
	});

	it("filters audio and video mention references for image generation", () => {
		useDocumentsStore.getState().hydrateWorkspaceDocuments({
			workspaceDir: "/workspace/project-a",
			projectId: "project-a",
			documents: [
				baseDocument({
					id: "story-doc",
					title: "故事",
					content: section.markdown,
				}),
				baseDocument({
					category: "character",
					id: "character-doc",
					title: "沈阔",
					content: "<!-- section-id: section_character -->\n## 沈阔（普通状态）\n\n23 岁男性。",
				}),
			],
		});

		render(
			<DocumentSectionGenerator
				section={section}
				selectedAssetKeys={[]}
				selectedGenerationAssets={[
					selectedGenerationAsset({
						mediaAssetId: "selected-ref",
						resourceId: "section_character",
						resourceType: "character",
						sourceDocumentId: "character-doc",
						title: "沈阔选中图",
						url: "/api/v1/media-assets/selected-ref/content",
					}),
					selectedGenerationAsset({
						id: "selected-voice",
						kind: "audio",
						mediaAssetId: "selected-voice",
						mimeType: "audio/mpeg",
						resourceId: "section_character",
						resourceType: "character",
						sourceDocumentId: "character-doc",
						title: "沈阔音色",
						url: "/api/v1/media-assets/selected-voice/content",
					}),
					selectedGenerationAsset({
						id: "selected-video",
						kind: "video",
						mediaAssetId: "selected-video",
						mimeType: "video/mp4",
						resourceId: "section_character",
						resourceType: "character",
						sourceDocumentId: "character-doc",
						title: "沈阔视频",
						url: "/api/v1/media-assets/selected-video/content",
					}),
				]}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onToggleAsset={vi.fn()}
			/>,
		);

		const previewReferences = resolveReferencePreviewAssets(capturedWorkspaceProps);
		const referenceAssetIds = resolveReferenceAssetIds(capturedWorkspaceProps);
		const referenceBindings = resolveReferenceBindings(capturedWorkspaceProps);

		expect(capturedWorkspaceProps?.kind).toBe("image");
		expect(previewReferences).toEqual([
			expect.objectContaining({
				kind: "image",
				url: "/api/v1/media-assets/selected-ref/content",
			}),
		]);
		expect(referenceAssetIds).toEqual(["selected-ref"]);
		expect(referenceBindings).toEqual([
			{
				assetId: "selected-ref",
				blockId: "section_character",
				documentId: "character-doc",
				kind: "section",
				referenceName: "沈阔（普通状态）",
			},
		]);
	});

	it("passes selected character audio as video mention reference material", () => {
		useDocumentsStore.getState().hydrateWorkspaceDocuments({
			workspaceDir: "/workspace/project-a",
			projectId: "project-a",
			documents: [
				baseDocument({
					id: "story-doc",
					title: "故事",
					content: section.markdown,
				}),
				baseDocument({
					category: "character",
					id: "character-doc",
					title: "沈阔",
					content: "<!-- section-id: section_character -->\n## 沈阔（普通状态）\n\n23 岁男性。",
				}),
			],
		});

		render(
			<DocumentSectionGenerator
				kind="video"
				section={section}
				selectedGenerationAssets={[
					selectedGenerationAsset({
						id: "selected-voice",
						kind: "audio",
						mediaAssetId: "selected-voice",
						mimeType: "audio/mpeg",
						resourceId: "section_character",
						resourceType: "character",
						sourceDocumentId: "character-doc",
						title: "沈阔音色",
						url: "/api/v1/media-assets/selected-voice/content",
					}),
				]}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onToggleAsset={vi.fn()}
			/>,
		);

		const previewReferences = resolveReferencePreviewAssets(capturedWorkspaceProps);
		const referenceAssetIds = resolveReferenceAssetIds(capturedWorkspaceProps);
		const referenceBindings = resolveReferenceBindings(capturedWorkspaceProps);

		expect(previewReferences).toEqual([
			expect.objectContaining({
				kind: "audio",
				url: "/api/v1/media-assets/selected-voice/content",
			}),
		]);
		expect(referenceAssetIds).toEqual(["selected-voice"]);
		expect(referenceBindings).toEqual([
			{
				assetId: "selected-voice",
				blockId: "section_character",
				documentId: "character-doc",
				kind: "section",
				referenceName: "沈阔（普通状态）",
			},
		]);
	});

	it("removes a selected character image reference without removing the selected audio", () => {
		useDocumentsStore.getState().hydrateWorkspaceDocuments({
			workspaceDir: "/workspace/project-a",
			projectId: "project-a",
			documents: [
				baseDocument({
					id: "story-doc",
					title: "故事",
					content: section.markdown,
				}),
				baseDocument({
					category: "character",
					id: "character-doc",
					title: "沈阔",
					content: "<!-- section-id: section_character -->\n## 沈阔（普通状态）\n\n23 岁男性。",
				}),
			],
		});

		render(
			<DocumentSectionGenerator
				kind="video"
				section={section}
				selectedGenerationAssets={[
					selectedGenerationAsset({
						mediaAssetId: "selected-ref",
						resourceId: "section_character",
						resourceType: "character",
						sourceDocumentId: "character-doc",
						title: "沈阔选中图",
						url: "/api/v1/media-assets/selected-ref/content",
					}),
					selectedGenerationAsset({
						id: "selected-voice",
						kind: "audio",
						mediaAssetId: "selected-voice",
						mimeType: "audio/mpeg",
						resourceId: "section_character",
						resourceType: "character",
						sourceDocumentId: "character-doc",
						title: "沈阔音色",
						url: "/api/v1/media-assets/selected-voice/content",
					}),
				]}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onToggleAsset={vi.fn()}
			/>,
		);

		const initialReferences = resolveReferencePreviewAssets(capturedWorkspaceProps);
		expect(initialReferences.map((asset) => asset.kind)).toEqual(["image", "audio"]);

		act(() => {
			capturedWorkspaceProps?.onRemoveReferencePreview?.(initialReferences[0]);
		});

		const previewReferences = resolveReferencePreviewAssets(capturedWorkspaceProps);
		const referenceAssetIds = resolveReferenceAssetIds(capturedWorkspaceProps);
		const referenceBindings = resolveReferenceBindings(capturedWorkspaceProps);

		expect(previewReferences).toEqual([
			expect.objectContaining({
				kind: "audio",
				url: "/api/v1/media-assets/selected-voice/content",
			}),
		]);
		expect(referenceAssetIds).toEqual(["selected-voice"]);
		expect(referenceBindings).toEqual([
			{
				assetId: "selected-voice",
				blockId: "section_character",
				documentId: "character-doc",
				kind: "section",
				referenceName: "沈阔（普通状态）",
			},
		]);
	});

	it("removes a selected character audio reference without removing the selected image", () => {
		useDocumentsStore.getState().hydrateWorkspaceDocuments({
			workspaceDir: "/workspace/project-a",
			projectId: "project-a",
			documents: [
				baseDocument({
					id: "story-doc",
					title: "故事",
					content: section.markdown,
				}),
				baseDocument({
					category: "character",
					id: "character-doc",
					title: "沈阔",
					content: "<!-- section-id: section_character -->\n## 沈阔（普通状态）\n\n23 岁男性。",
				}),
			],
		});

		render(
			<DocumentSectionGenerator
				kind="video"
				section={section}
				selectedGenerationAssets={[
					selectedGenerationAsset({
						mediaAssetId: "selected-ref",
						resourceId: "section_character",
						resourceType: "character",
						sourceDocumentId: "character-doc",
						title: "沈阔选中图",
						url: "/api/v1/media-assets/selected-ref/content",
					}),
					selectedGenerationAsset({
						id: "selected-voice",
						kind: "audio",
						mediaAssetId: "selected-voice",
						mimeType: "audio/mpeg",
						resourceId: "section_character",
						resourceType: "character",
						sourceDocumentId: "character-doc",
						title: "沈阔音色",
						url: "/api/v1/media-assets/selected-voice/content",
					}),
				]}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onToggleAsset={vi.fn()}
			/>,
		);

		const initialReferences = resolveReferencePreviewAssets(capturedWorkspaceProps);
		expect(initialReferences.map((asset) => asset.kind)).toEqual(["image", "audio"]);

		act(() => {
			capturedWorkspaceProps?.onRemoveReferencePreview?.(initialReferences[1]);
		});

		const previewReferences = resolveReferencePreviewAssets(capturedWorkspaceProps);
		const referenceAssetIds = resolveReferenceAssetIds(capturedWorkspaceProps);
		const referenceBindings = resolveReferenceBindings(capturedWorkspaceProps);

		expect(previewReferences).toEqual([
			expect.objectContaining({
				kind: "image",
				url: "/api/v1/media-assets/selected-ref/content",
			}),
		]);
		expect(referenceAssetIds).toEqual(["selected-ref"]);
		expect(referenceBindings).toEqual([
			{
				assetId: "selected-ref",
				blockId: "section_character",
				documentId: "character-doc",
				kind: "section",
				referenceName: "沈阔（普通状态）",
			},
		]);
	});

	it("clears mention references when the prompt has been reset", () => {
		render(
			<DocumentSectionGenerator
				kind="video"
				section={section}
				selectedGenerationAssets={[
					selectedGenerationAsset({
						mediaAssetId: "selected-ref",
						resourceId: "section_character",
						resourceType: "character",
						sourceDocumentId: "character-doc",
						title: "沈阔选中图",
						url: "/api/v1/media-assets/selected-ref/content",
					}),
					selectedGenerationAsset({
						id: "selected-voice",
						kind: "audio",
						mediaAssetId: "selected-voice",
						mimeType: "audio/mpeg",
						resourceId: "section_character",
						resourceType: "character",
						sourceDocumentId: "character-doc",
						title: "沈阔音色",
						url: "/api/v1/media-assets/selected-voice/content",
					}),
				]}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onToggleAsset={vi.fn()}
			/>,
		);

		expect(resolveReferencePreviewAssets(capturedWorkspaceProps)).toHaveLength(2);
		expect(resolveReferencePreviewAssets(capturedWorkspaceProps, "")).toEqual([]);
		expect(resolveReferenceAssetIds(capturedWorkspaceProps, "")).toEqual([]);
		expect(resolveReferenceBindings(capturedWorkspaceProps, "")).toEqual([]);
	});

	it("uses the media asset URL when a selected character audio has only an id", () => {
		useDocumentsStore.getState().hydrateWorkspaceDocuments({
			workspaceDir: "/workspace/project-a",
			projectId: "project-a",
			documents: [
				baseDocument({
					id: "story-doc",
					title: "故事",
					content: section.markdown,
				}),
				baseDocument({
					category: "character",
					id: "character-doc",
					title: "沈阔",
					content: "<!-- section-id: section_character -->\n## 沈阔（普通状态）\n\n23 岁男性。",
				}),
			],
		});

		render(
			<DocumentSectionGenerator
				kind="video"
				section={section}
				selectedGenerationAssets={[
					selectedGenerationAsset({
						id: "selected-voice",
						kind: "audio",
						mediaAssetId: "selected-voice",
						mimeType: "audio/mpeg",
						resourceId: "section_character",
						resourceType: "character",
						sourceDocumentId: "character-doc",
						title: "沈阔音色",
					}),
				]}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onToggleAsset={vi.fn()}
			/>,
		);

		const previewReferences = resolveReferencePreviewAssets(capturedWorkspaceProps);
		const referenceAssetIds = resolveReferenceAssetIds(capturedWorkspaceProps);

		expect(previewReferences[0]).toEqual(
			expect.objectContaining({
				kind: "audio",
				url: "/api/v1/media-assets/selected-voice/content",
			}),
		);
		expect(referenceAssetIds).toEqual(["selected-voice"]);
	});

	it("does not pass url-only selected audio as video reference URLs", () => {
		useDocumentsStore.getState().hydrateWorkspaceDocuments({
			workspaceDir: "/workspace/project-a",
			projectId: "project-a",
			documents: [
				baseDocument({
					id: "story-doc",
					title: "故事",
					content: section.markdown,
				}),
				baseDocument({
					category: "character",
					id: "character-doc",
					title: "沈阔",
					content: "<!-- section-id: section_character -->\n## 沈阔（普通状态）\n\n23 岁男性。",
				}),
			],
		});

		render(
			<DocumentSectionGenerator
				kind="video"
				section={section}
				selectedGenerationAssets={[
					selectedGenerationAsset({
						id: "selected-preview-voice",
						kind: "audio",
						mimeType: "audio/mpeg",
						resourceId: "section_character",
						resourceType: "character",
						sourceDocumentId: "character-doc",
						title: "沈阔试听音色",
						url: "/api/v1/generation/voice-previews/official.minimax-speech/warm-bestie",
					}),
				]}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onToggleAsset={vi.fn()}
			/>,
		);

		expect(resolveReferencePreviewAssets(capturedWorkspaceProps)).toEqual([]);
		expect(resolveReferenceAssetIds(capturedWorkspaceProps)).toEqual([]);
		expect(resolveReferenceBindings(capturedWorkspaceProps)).toEqual([]);
	});

	it("hands the workspace the section's outside generation so the dialog can say 生成中", async () => {
		vi.spyOn(workspaceApi, "getWorkspaceDocumentResources").mockResolvedValue({
			resources: [
				{
					id: "res-character",
					blockId: "section_character",
					sectionId: "section_character",
					documentId: "character-doc",
					title: "沈阔（普通状态）",
					markdown: "## 沈阔（普通状态）",
					headingLevel: 2,
					headingOccurrence: 1,
				},
			],
		} as Awaited<ReturnType<typeof workspaceApi.getWorkspaceDocumentResources>>);
		// 批量在外面跑：任务还没落库，只有资源栏的乐观占位。
		useMediaGenerationStore.getState().markGenerating("res-character", {
			message: "正在优化提示词",
			taskId: "batch:batch-1:item-1",
		});

		render(
			<SWRConfig value={{ provider: () => new Map() }}>
				<DocumentSectionGenerator
					kind="image"
					projectId="project-a"
					resolveLatestSection={false}
					section={{
						...section,
						blockId: "section_character",
						documentId: "character-doc",
						headingText: "沈阔（普通状态）",
					}}
					onGenerationComplete={vi.fn()}
					onGenerationError={vi.fn()}
					onGenerationStart={vi.fn()}
				/>
			</SWRConfig>,
		);

		await waitFor(() => {
			expect(capturedWorkspaceProps?.sectionGenerationActivity?.kind).toBe("pending");
		});
		expect(capturedWorkspaceProps?.sectionGenerationActivity?.message).toBe("正在优化提示词");
	});
});

const selectedGenerationAsset = (
	overrides: Partial<SelectedGenerationAsset> = {},
): SelectedGenerationAsset => ({
	assetIndex: 0,
	id: "selected-asset",
	kind: "image",
	resourceType: "character",
	...overrides,
});

const resolveReferencePreviewAssets = (
	props: MediaGenerationWorkspaceProps | null,
	prompt = props?.initialPrompt ?? "",
) => {
	if (!props) return [];
	const value = props.referencePreviewAssets;
	if (!value) return [];

	return typeof value === "function" ? value(prompt) : value;
};

const resolveReferenceAssetIds = (
	props: MediaGenerationWorkspaceProps | null,
	prompt = props?.initialPrompt ?? "",
) => {
	if (!props) return [];
	const value = props.extraReferenceAssetIds;
	if (!value) return [];

	return typeof value === "function" ? value(prompt) : value;
};

const resolveReferenceBindings = (
	props: MediaGenerationWorkspaceProps | null,
	prompt = props?.initialPrompt ?? "",
) => {
	if (!props) return [];
	const value = props.extraReferenceBindings;
	if (!value) return [];

	return typeof value === "function" ? value(prompt) : value;
};
