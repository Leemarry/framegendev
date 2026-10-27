import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PhotoProvider } from "react-photo-view";
import { describe, expect, it, vi } from "vitest";
import type {
	SectionReferenceImage,
	SelectedGenerationAsset,
} from "@/domains/generation/api/generation";
import { DocumentSectionReferenceManager } from "@/domains/documents/components/DocumentSectionReferenceManager";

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

describe("DocumentSectionReferenceManager", () => {
	it("shows secondary thumbnails directly and only offers same-category additions", async () => {
		const onReplace = vi.fn().mockResolvedValue(undefined);
		render(
			<PhotoProvider>
				<DocumentSectionReferenceManager
					category="character"
					documentId="doc-1"
					referenceAssets={[referenceAsset]}
					sectionId="section-1"
					selectedAssets={[
						selectedAsset("main-image", "character", "当前主图"),
						selectedAsset("character-extra", "character", "角色备选"),
						selectedAsset("prop-extra", "prop", "道具备选"),
					]}
					onReplace={onReplace}
				/>
			</PhotoProvider>,
		);

		expect(screen.getByRole("button", { name: "预览副图 1" })).toBeInTheDocument();
		expect(screen.queryByText("角色备选")).not.toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "添加副图参考" }));

		expect(await screen.findByText("添加副图参考")).toBeInTheDocument();
		expect(screen.getByText("角色备选")).toBeInTheDocument();
		expect(screen.queryByText("道具备选")).not.toBeInTheDocument();

		fireEvent.click(screen.getByText("角色备选"));
		await waitFor(() => {
			expect(onReplace).toHaveBeenCalledWith("section-1", ["existing-ref", "character-extra"]);
		});
	});
});
