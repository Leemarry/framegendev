import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PhotoProvider } from "react-photo-view";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
	SectionReferenceImage,
	SelectedGenerationAsset,
} from "@/domains/generation/api/generation";
import type { MediaAsset } from "@/domains/workspace/api/media";
import { getMediaAssets, uploadMediaAsset } from "@/domains/workspace/api/media";
import { DocumentSectionReferenceManager } from "@/domains/documents/components/DocumentSectionReferenceManager";

vi.mock("@/domains/workspace/api/media", () => ({
	getMediaAssets: vi.fn(),
	mediaAssetsKey: "/media-assets",
	uploadMediaAsset: vi.fn(),
}));

const selectedAsset = (
	id: string,
	resourceType: SelectedGenerationAsset["resourceType"],
	title: string,
): SelectedGenerationAsset =>
	({
		id,
		kind: "image",
		mediaAssetId: id,
		resourceId: "section-1",
		resourceType,
		sourceDocumentId: "doc-1",
		title,
		url: `https://example.test/${id}.png`,
	}) as SelectedGenerationAsset;

const mediaAsset = (id: string, filename: string): MediaAsset => ({
	id,
	kind: "image",
	filename,
	mimeType: "image/png",
	sizeBytes: 0,
	url: `https://example.test/${id}.png`,
	createdAt: "2026-10-27T00:00:00Z",
	updatedAt: "2026-10-27T00:00:00Z",
});

const referenceAsset: SectionReferenceImage = {
	assetId: "existing-ref",
	documentId: "doc-1",
	id: "ref-1",
	kind: "image",
	projectId: "project-1",
	sectionId: "section-1",
	sortOrder: 0,
	title: "已有副图",
	url: "https://example.test/existing-ref.png",
};

const renderManager = (props: {
	layout?: "overlay" | "strip";
	referenceAssets: SectionReferenceImage[];
	selectedAssets?: SelectedGenerationAsset[];
	showPrimaryBadge?: boolean;
	onReplace?: (sectionId: string, assetIds: string[]) => Promise<void>;
}) =>
	render(
		<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
			<PhotoProvider>
				<DocumentSectionReferenceManager
					category="character"
					documentId="doc-1"
					layout={props.layout ?? "strip"}
					projectId="project-1"
					referenceAssets={props.referenceAssets}
					sectionId="section-1"
					selectedAssets={
						props.selectedAssets ?? [selectedAsset("main-image", "character", "当前主图")]
					}
					showPrimaryBadge={props.showPrimaryBadge ?? false}
					onReplace={props.onReplace ?? vi.fn().mockResolvedValue(undefined)}
				/>
			</PhotoProvider>
		</SWRConfig>,
	);

describe("DocumentSectionReferenceManager", () => {
	beforeEach(() => {
		vi.mocked(getMediaAssets).mockResolvedValue({
			assets: [
				mediaAsset("existing-ref", "已有副图"),
				mediaAsset("character-extra", "角色备选"),
				mediaAsset("prop-extra", "道具备选"),
			],
		});
		vi.mocked(uploadMediaAsset).mockReset();
	});

	afterEach(cleanup);

	it("removes a secondary image directly and reports save failures", async () => {
		const onReplace = vi.fn().mockRejectedValue(new Error("保存失败"));
		renderManager({ referenceAssets: [referenceAsset], onReplace });
		fireEvent.click(screen.getByRole("button", { name: "移除副图 已有副图" }));
		await waitFor(() => expect(onReplace).toHaveBeenCalledWith("section-1", []));
		expect(await screen.findByRole("alert")).toHaveTextContent("保存失败");
		expect(screen.getByRole("button", { name: "预览副图 1" })).toBeInTheDocument();
	});

	it("shows a single add affordance when there are no secondary references", () => {
		renderManager({ layout: "overlay", referenceAssets: [] });

		expect(screen.getByRole("button", { name: "添加副图参考" })).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "预览副图 1" })).not.toBeInTheDocument();
	});

	it("renders secondary thumbnails over the main image", () => {
		renderManager({
			layout: "overlay",
			referenceAssets: [
				referenceAsset,
				{
					...referenceAsset,
					assetId: "existing-ref-2",
					id: "ref-2",
					sortOrder: 1,
					title: "第二张副图",
				},
			],
		});

		expect(screen.getByRole("button", { name: "预览副图 1" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "预览副图 2" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "添加副图参考" })).toBeInTheDocument();
	});

	it("opens the same picker from the 主图 badge", async () => {
		renderManager({
			layout: "overlay",
			referenceAssets: [referenceAsset],
			showPrimaryBadge: true,
		});

		fireEvent.click(screen.getByRole("button", { name: "主图" }));

		expect(await screen.findByRole("dialog", { name: "从素材库中选择" })).toBeInTheDocument();
	});

	it("opens the project material library with the main image and current references", async () => {
		const onReplace = vi.fn().mockResolvedValue(undefined);
		renderManager({ referenceAssets: [referenceAsset], onReplace });

		fireEvent.click(screen.getByRole("button", { name: "添加副图参考" }));

		const dialog = await screen.findByRole("dialog", { name: "从素材库中选择" });
		expect(dialog).toBeInTheDocument();
		expect(screen.getByAltText("当前主图")).toBeInTheDocument();
		expect(screen.getByText("已选副图 1")).toBeInTheDocument();
		expect(screen.getByAltText("当前主图").parentElement?.className).toContain("size-20");
		expect(
			screen
				.getAllByAltText("已有副图")
				.some((image) => image.parentElement?.className.includes("size-20")),
		).toBe(true);
		expect(screen.getByText("角色备选")).toBeInTheDocument();
		expect(screen.getByText("道具备选")).toBeInTheDocument();

		fireEvent.click(screen.getByRole("checkbox", { name: /角色备选/ }));
		fireEvent.click(screen.getByRole("button", { name: "保存副图" }));

		await waitFor(() => {
			expect(onReplace).toHaveBeenCalledWith("section-1", ["existing-ref", "character-extra"]);
		});
	});

	it("removes a selected secondary reference inside the dialog", async () => {
		const onReplace = vi.fn().mockResolvedValue(undefined);
		renderManager({ referenceAssets: [referenceAsset], onReplace });

		fireEvent.click(screen.getByRole("button", { name: "添加副图参考" }));
		await screen.findByRole("dialog", { name: "从素材库中选择" });
		fireEvent.click(screen.getByRole("button", { name: "移除副图 已有副图" }));

		expect(screen.getByText("已选副图 0")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "保存副图" }));

		await waitFor(() => {
			expect(onReplace).toHaveBeenCalledWith("section-1", []);
		});
	});

	it("uploads an image into the material library and selects it as a secondary reference", async () => {
		vi.mocked(uploadMediaAsset).mockResolvedValue(mediaAsset("uploaded-ref", "新上传.png"));
		const onReplace = vi.fn().mockResolvedValue(undefined);
		renderManager({ referenceAssets: [referenceAsset], onReplace });

		fireEvent.click(screen.getByRole("button", { name: "添加副图参考" }));
		await screen.findByRole("dialog", { name: "从素材库中选择" });

		fireEvent.change(screen.getByLabelText("上传图片素材"), {
			target: {
				files: [new File(["image"], "新上传.png", { type: "image/png" })],
			},
		});

		expect(await screen.findByText("已选副图 2")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "保存副图" }));

		await waitFor(() => {
			expect(onReplace).toHaveBeenCalledWith(
				"section-1",
				expect.arrayContaining(["existing-ref", "uploaded-ref"]),
			);
		});
		expect(uploadMediaAsset).toHaveBeenCalledWith(expect.any(File), "project-1", undefined);
	});
});
