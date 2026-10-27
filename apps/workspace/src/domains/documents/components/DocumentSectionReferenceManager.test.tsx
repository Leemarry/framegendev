import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { SelectedGenerationAsset } from "@/domains/generation/api/generation";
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

describe("DocumentSectionReferenceManager", () => {
	it("opens a compact dialog and only offers assets from the current category", async () => {
		const onReplace = vi.fn().mockResolvedValue(undefined);
		render(
			<DocumentSectionReferenceManager
				category="character"
				documentId="doc-1"
				referenceAssets={[]}
				sectionId="section-1"
				selectedAssets={[
					selectedAsset("main-image", "character", "当前主图"),
					selectedAsset("character-extra", "character", "角色备选"),
					selectedAsset("prop-extra", "prop", "道具备选"),
				]}
				onReplace={onReplace}
			/>,
		);

		expect(screen.queryByText("角色备选")).not.toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: /副图/ }));

		expect(await screen.findByText("副图参考")).toBeInTheDocument();
		expect(screen.getByText("角色备选")).toBeInTheDocument();
		expect(screen.queryByText("道具备选")).not.toBeInTheDocument();

		fireEvent.click(screen.getByText("角色备选"));
		await waitFor(() => {
			expect(onReplace).toHaveBeenCalledWith("section-1", ["character-extra"]);
		});
	});
});
