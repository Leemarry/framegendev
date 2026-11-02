import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DocumentSectionGeneratorProps } from "@/domains/documents/components/DocumentSectionGenerator";
import type { MarkdownSectionContext } from "@/domains/documents/components/MarkdownHybridEditor";
import { ImageGenerationDialog } from "@/shared/components/generation-dialogs/ImageGenerationDialog";
import { SWRConfig } from "swr";
import * as workspaceApi from "@/domains/workspace/api/workspace";

let capturedGeneratorProps: DocumentSectionGeneratorProps | null = null;
let capturedGeneratorPropsList: DocumentSectionGeneratorProps[] = [];

vi.mock("@/domains/documents/components/DocumentSectionGenerator", () => ({
	DocumentSectionGenerator: (props: DocumentSectionGeneratorProps) => {
		capturedGeneratorProps = props;
		capturedGeneratorPropsList.push(props);
		return <div data-testid="section-generator" data-section-id={props.section.blockId} />;
	},
}));

const section: MarkdownSectionContext = {
	blockId: "section_character",
	documentId: "story-doc",
	headingLevel: 2,
	headingOccurrence: 1,
	headingText: "主角 / 低阶散修",
	markdown: "## 主角 / 低阶散修\n\n角色设定。",
	plainText: "主角 / 低阶散修\n\n角色设定。",
	prompt: "角色设定。",
};

describe("ImageGenerationDialog", () => {
	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
		capturedGeneratorProps = null;
		capturedGeneratorPropsList = [];
	});

	it("keeps each section's edited prompt when switching targets", async () => {
		const resources = [
			{
				id: "one",
				blockId: section.blockId,
				sectionId: section.blockId,
				documentId: section.documentId,
				title: section.headingText,
				markdown: section.markdown,
				prompt: section.prompt,
				headingLevel: 2,
				headingOccurrence: 1,
			},
			{
				id: "two",
				blockId: "section_two",
				sectionId: "section_two",
				documentId: section.documentId,
				title: "配角",
				markdown: "## 配角",
				prompt: "配角描述",
				headingLevel: 2,
				headingOccurrence: 1,
			},
		];
		vi.spyOn(workspaceApi, "getWorkspaceDocumentResources").mockResolvedValue({
			resources,
		} as Awaited<ReturnType<typeof workspaceApi.getWorkspaceDocumentResources>>);
		render(
			<SWRConfig value={{ provider: () => new Map() }}>
				<ImageGenerationDialog
					open
					projectId="project"
					section={section}
					onGenerationComplete={vi.fn()}
					onGenerationError={vi.fn()}
					onGenerationStart={vi.fn()}
					onOpenChange={vi.fn()}
				/>
			</SWRConfig>,
		);
		await screen.findByRole("button", { name: "切换到素材：配角" });
		act(() => capturedGeneratorProps?.onPromptDraftChange?.("编辑后的角色"));
		fireEvent.click(screen.getByRole("button", { name: "切换到素材：配角" }));
		await waitFor(() => expect(capturedGeneratorProps?.section.blockId).toBe("section_two"));
		fireEvent.click(screen.getByRole("button", { name: `切换到素材：${section.headingText}` }));
		await waitFor(() => expect(capturedGeneratorProps?.promptDraft).toBe("编辑后的角色"));
	});

	it("marks the target as 生成中 while the same section is generating outside", async () => {
		const resources = [
			{
				id: "res-xiaque",
				blockId: section.blockId,
				sectionId: section.blockId,
				documentId: section.documentId,
				title: "小缺",
				markdown: section.markdown,
				prompt: section.prompt,
				headingLevel: 2,
				headingOccurrence: 1,
			},
		];
		vi.spyOn(workspaceApi, "getWorkspaceDocumentResources").mockResolvedValue({
			resources,
		} as Awaited<ReturnType<typeof workspaceApi.getWorkspaceDocumentResources>>);
		const generationApi = await import("@/domains/generation/api/generation");
		vi.spyOn(generationApi, "getGenerationTasks").mockResolvedValue({
			tasks: [
				{
					id: "task-outside",
					kind: "image",
					routeId: "route",
					familyId: "family",
					versionId: "version",
					provider: "provider",
					modelId: "model-id",
					model: "model",
					prompt: "小缺的角色设定图",
					referenceUrls: [],
					referenceAssetIds: [],
					params: {},
					status: "running",
					message: "",
					assets: [],
					usage: {
						inputTokens: 0,
						outputTokens: 0,
						totalTokens: 0,
						reasoningTokens: 0,
						cachedTokens: 0,
					},
					createdAt: "2026-01-01T00:00:00.000Z",
					updatedAt: "2026-01-01T00:00:00.000Z",
					retryCount: 0,
					documentId: section.documentId,
					sectionId: section.blockId,
				},
			],
		} as Awaited<ReturnType<typeof generationApi.getGenerationTasks>>);

		render(
			<SWRConfig value={{ provider: () => new Map() }}>
				<ImageGenerationDialog
					open
					projectId="project"
					section={section}
					onGenerationComplete={vi.fn()}
					onGenerationError={vi.fn()}
					onGenerationStart={vi.fn()}
					onOpenChange={vi.fn()}
				/>
			</SWRConfig>,
		);

		await screen.findByRole("button", { name: "切换到素材：小缺" });
		await waitFor(() => {
			expect(screen.getByText("生成中")).toBeTruthy();
		});
		expect(
			screen.getByRole("button", { name: "切换到素材：小缺" }).getAttribute("data-generation"),
		).toBe("generating");
	});

	it("opens the material library picker from the title bar", async () => {
		render(
			<ImageGenerationDialog
				open
				section={section}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onOpenChange={vi.fn()}
				onToggleImage={vi.fn()}
			/>,
		);

		expect(screen.getByRole("button", { name: "生成历史" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "从素材库中选择" }));

		await waitFor(() => {
			expect(capturedGeneratorProps?.materialLibraryImportOpen).toBe(true);
		});
		expect(capturedGeneratorProps?.kind).toBeUndefined();
	});

	it("opens from a closed notification request without requiring a prior section", async () => {
		const props = {
			onGenerationComplete: vi.fn(),
			onGenerationError: vi.fn(),
			onGenerationStart: vi.fn(),
			onOpenChange: vi.fn(),
			onToggleImage: vi.fn(),
		};
		const { rerender } = render(<ImageGenerationDialog {...props} open={false} section={null} />);

		expect(screen.queryByTestId("section-generator")).toBeNull();

		rerender(<ImageGenerationDialog {...props} open section={section} />);

		await waitFor(() => {
			expect(screen.getByTestId("section-generator").getAttribute("data-section-id")).toBe(
				"section_character",
			);
		});
	});

	it("opens reference generation in a child dialog without replacing the current section", async () => {
		const parentOpenReferenceGeneration = vi.fn();
		const selectedAssetKeys = vi.fn((targetSection: MarkdownSectionContext) => [
			`image:${targetSection.blockId}`,
		]);
		const referenceSection: MarkdownSectionContext = {
			blockId: "section_reference",
			documentId: "story-doc",
			headingLevel: 2,
			headingOccurrence: 1,
			headingText: "引用角色",
			markdown: "## 引用角色\n\n角色参考。",
			plainText: "引用角色\n\n角色参考。",
			prompt: "角色参考。",
		};

		render(
			<ImageGenerationDialog
				open
				section={section}
				selectedAssetKeys={selectedAssetKeys}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onOpenChange={vi.fn()}
				onOpenReferenceGeneration={parentOpenReferenceGeneration}
				onToggleImage={vi.fn()}
			/>,
		);

		const currentDialogGeneratorProps = capturedGeneratorPropsList[0];
		expect(currentDialogGeneratorProps?.section).toBe(section);

		await act(async () => {
			currentDialogGeneratorProps?.onOpenReferenceGeneration?.(referenceSection);
		});

		await waitFor(() => {
			expect(capturedGeneratorPropsList.at(-1)?.section).toBe(referenceSection);
		});
		expect(capturedGeneratorPropsList[0]?.section).toBe(section);
		expect(parentOpenReferenceGeneration).not.toHaveBeenCalled();
		expect(capturedGeneratorPropsList.at(-1)?.selectedAssetKeys).toEqual([
			"image:section_reference",
		]);
	});

	it("does not duplicate a child dialog when the same reference section is opened twice", async () => {
		const referenceSection: MarkdownSectionContext = {
			blockId: "section_reference",
			documentId: "story-doc",
			headingLevel: 2,
			headingOccurrence: 1,
			headingText: "引用角色",
			markdown: "## 引用角色\n\n角色参考。",
			plainText: "引用角色\n\n角色参考。",
			prompt: "角色参考。",
		};

		render(
			<ImageGenerationDialog
				open
				section={section}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onOpenChange={vi.fn()}
				onToggleImage={vi.fn()}
			/>,
		);

		await act(async () => {
			capturedGeneratorPropsList[0]?.onOpenReferenceGeneration?.(referenceSection);
			capturedGeneratorPropsList[0]?.onOpenReferenceGeneration?.(referenceSection);
		});

		await waitFor(() => {
			expect(
				screen
					.getAllByTestId("section-generator")
					.map((element) => element.getAttribute("data-section-id")),
			).toEqual(["section_character", "section_reference"]);
		});
	});

	it("keeps nested reference generation in a section dialog stack", async () => {
		const firstReferenceSection: MarkdownSectionContext = {
			blockId: "section_reference",
			documentId: "story-doc",
			headingLevel: 2,
			headingOccurrence: 1,
			headingText: "引用角色",
			markdown: "## 引用角色\n\n角色参考。",
			plainText: "引用角色\n\n角色参考。",
			prompt: "角色参考。",
		};
		const secondReferenceSection: MarkdownSectionContext = {
			blockId: "section_reference_child",
			documentId: "story-doc",
			headingLevel: 3,
			headingOccurrence: 1,
			headingText: "引用角色细节",
			markdown: "### 引用角色细节\n\n角色细节参考。",
			plainText: "引用角色细节\n\n角色细节参考。",
			prompt: "角色细节参考。",
		};

		render(
			<ImageGenerationDialog
				open
				section={section}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onOpenChange={vi.fn()}
				onToggleImage={vi.fn()}
			/>,
		);

		await act(async () => {
			capturedGeneratorPropsList[0]?.onOpenReferenceGeneration?.(firstReferenceSection);
		});

		await waitFor(() => {
			expect(
				screen
					.getAllByTestId("section-generator")
					.map((element) => element.getAttribute("data-section-id")),
			).toEqual(["section_character", "section_reference"]);
		});

		const firstReferenceProps = capturedGeneratorPropsList.find(
			(props) => props.section.blockId === "section_reference",
		);
		await act(async () => {
			firstReferenceProps?.onOpenReferenceGeneration?.(secondReferenceSection);
		});

		await waitFor(() => {
			expect(
				screen
					.getAllByTestId("section-generator")
					.map((element) => element.getAttribute("data-section-id")),
			).toEqual(["section_character", "section_reference", "section_reference_child"]);
		});
	});

	it("passes undefined selectedAssetKeys through so the section generator falls back to the selected-assets store", () => {
		render(
			<ImageGenerationDialog
				open
				section={section}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onOpenChange={vi.fn()}
			/>,
		);

		// A concrete [] here would short-circuit DocumentSectionGenerator's
		// fallback to the authoritative selected-assets store, leaving the
		// already-定稿 asset unchecked when the dialog reopens.
		expect(capturedGeneratorProps).not.toBeNull();
		expect(capturedGeneratorProps?.selectedAssetKeys).toBeUndefined();
	});

	it("toggles the generated image on the dialog section that owns the asset", async () => {
		const onToggleImage = vi.fn();
		const referenceSection: MarkdownSectionContext = {
			blockId: "section_reference",
			documentId: "story-doc",
			headingLevel: 2,
			headingOccurrence: 1,
			headingText: "引用角色",
			markdown: "## 引用角色\n\n角色参考。",
			plainText: "引用角色\n\n角色参考。",
			prompt: "角色参考。",
		};

		render(
			<ImageGenerationDialog
				open
				section={section}
				onGenerationComplete={vi.fn()}
				onGenerationError={vi.fn()}
				onGenerationStart={vi.fn()}
				onOpenChange={vi.fn()}
				onToggleImage={onToggleImage}
			/>,
		);

		await act(async () => {
			capturedGeneratorPropsList[0]?.onOpenReferenceGeneration?.(referenceSection);
		});

		const referenceProps = capturedGeneratorPropsList.find(
			(props) => props.section.blockId === "section_reference",
		);
		const asset = {
			kind: "image" as const,
			url: "/api/v1/media-assets/generated/content",
		};

		referenceProps?.onToggleAsset?.(asset, true);

		expect(onToggleImage).toHaveBeenCalledWith(referenceSection, asset, true);
		expect(onToggleImage).not.toHaveBeenCalledWith(section, asset, true);
	});
});
